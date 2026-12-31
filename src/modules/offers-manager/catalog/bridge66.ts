import {
  BadRequestException,
  ConflictException,
  NotFoundException,
  ServiceUnavailableException,
} from "@nestjs/common";

// Opt-in on a test backend on the worker host. Never forward the portal JWT.
export async function bridge66(
  actor: string,
  mode: "feed" | "request",
  body?: Record<string, unknown>,
) {
  const upgraded = process.env.AVIOA_V661 === "1";
  const key = upgraded ? process.env.AVIOA_V661_KEY : process.env.AVIOA_V66_KEY;
  if ((!upgraded && process.env.AVIOA_V66 !== "1") || !key || key.length < 40)
    throw new NotFoundException();
  let payload: string | undefined;
  if (mode === "request") {
    if (
      !body ||
      !Number.isSafeInteger(body.id) ||
      !Number.isSafeInteger(body.version) ||
      !["verify", "report"].includes(String(body.action))
    )
      throw new BadRequestException();
    if (
      upgraded &&
      body.action === "report" &&
      (typeof body.reason !== "string" ||
        body.reason.length > 40 ||
        (body.note !== undefined &&
          (typeof body.note !== "string" || body.note.length > 300)))
    )
      throw new BadRequestException();
    payload = JSON.stringify({
      ...(upgraded ? { reason: body.reason, note: body.note } : {}),
      id: body.id,
      version: body.version,
      action: body.action,
    });
  }
  try {
    const response = await fetch(
      (upgraded ? "http://127.0.0.1:18667/" : "http://127.0.0.1:18666/") + mode,
      {
        method: mode === "feed" ? "GET" : "POST",
        headers: {
          Authorization: "Bearer " + key,
          "X-Avioa-Actor": encodeURIComponent(actor),
          "Content-Type": "application/json",
        },
        redirect: "error",
        signal: AbortSignal.timeout(5000),
        body: payload,
      },
    );
    if (response.status === 409)
      throw new ConflictException("La tarifa ya cambió");
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (mode === "feed" && (data.protocol !== 66 || !Array.isArray(data.items)))
      throw new Error();
    return data;
  } catch (e) {
    if (e instanceof ConflictException) throw e;
    throw new ServiceUnavailableException("No se pudo verificar la vigencia");
  }
}
