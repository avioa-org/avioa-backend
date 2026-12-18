#!/usr/bin/env python3
"""Reparacion puntual de XLS-TI-051. Vista previa por defecto; --aplicar guarda.

Fuente verificada: reviewed-product-structures.json, backend commit
2f4d9c600d37c92408c4ea6aa596d6b4995fe4fa: enero 23-8 feb;
Todos los periodos comerciales indican 15 noches. P14 conserva la ultima
edicion de Producto, confirmada el 18/12/2026; no se restaura la fuente antigua.
No cambia el programa instalado ni ejecuta busquedas o sincronizaciones.
"""
import argparse
import base64
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from datetime import date, datetime, timezone
import unittest
import uuid

OFFER = "XLS-TI-051"
SOURCE = "2f4d9c600d37c92408c4ea6aa596d6b4995fe4fa"


class Detenido(RuntimeError):
    pass


def exigir(ok, message):
    if not ok:
        raise Detenido(message)


def fechas(period):
    yield "principal", period
    for key in ("extraDates", "sourceDates"):
        for i, value in enumerate(period.get(key) or []):
            # Los registros de origen ya resueltos son evidencia historica.
            if key == "sourceDates" and value.get("resolvedKey"):
                continue
            yield f"{key}[{i}]", value


def plan(payload, now):
    after = copy.deepcopy(payload)
    found = [o for o in after.get("offers", []) if o.get("id") == OFFER]
    exigir(len(found) == 1, "Se esperaba exactamente una oferta XLS-TI-051.")
    offer = found[0]
    title = str(offer.get("title", "")).lower()
    exigir("europa" in title and "17" in title, "La identidad de la oferta cambio.")
    periods = offer.get("periods", [])
    exigir(len({p.get("id") for p in periods}) == len(periods), "Periodos duplicados.")
    by_id = {p.get("id"): p for p in periods}
    changes = []
    p8 = by_id.get(OFFER + "-P8")
    exigir(p8 is not None, "No existe el periodo P8.")
    exigir(type(p8.get("nights")) is int and p8["nights"] in (14, 15),
           "P8 tiene un valor inesperado de noches.")
    if p8["nights"] == 14:
        p8["nights"] = 15
        changes.append({"periodo": p8["id"], "campo": "nights", "antes": 14, "despues": 15})

    targets = [
        (OFFER + "-P2", "2027-01-23", "2027-01-08", "end", "2027-02-08"),
    ]
    for pid, start, end, field, correct in targets:
        p = by_id.get(pid)
        exigir(p is not None, f"No existe el periodo {pid}.")
        good_start = correct if field == "start" else start
        good_end = correct if field == "end" else end
        matched = 0
        for location, d in fechas(p):
            pair = (d.get("start"), d.get("end"))
            if pair == (start, end):
                changes.append({"periodo": pid, "fecha": location, "campo": field,
                                "antes": d[field], "despues": correct})
                d[field] = correct
                matched += 1
            elif pair == (good_start, good_end):
                matched += 1
        # Si Producto ya cambio este periodo por otras fechas, se conserva.
        # Solo se modifica la pareja invertida exacta y previamente verificada.
    if changes:
        offer["updatedAt"] = now
    return after, changes


def mostrar_periodos(payload):
    offer = next(o for o in payload["offers"] if o.get("id") == OFFER)
    print("ESTADO ACTUAL (se conservan las fechas nuevas de Producto):")
    for p in offer["periods"]:
        if p.get("id") not in (OFFER+"-P2", OFFER+"-P8", OFFER+"-P14"):
            continue
        print(p["id"], "|", p.get("nights"), "noches")
        for location, d in fechas(p):
            print(" ", location, "|", d.get("start") or "sin fecha", "->", d.get("end") or "sin fecha")


def pg(sql):
    result = subprocess.run([
        "docker", "exec", "-i", "postgres", "sh", "-c",
        'exec psql -X -qAt -U "${POSTGRES_USER:-postgres}" -d avioa -v ON_ERROR_STOP=1',
    ], input=sql, text=True, capture_output=True, timeout=45)
    if result.returncode:
        # No volcar la sentencia ni el payload comercial en errores de psql.
        lines = result.stderr.strip().splitlines()
        detail = lines[0][:250] if lines else f"codigo {result.returncode}"
        raise Detenido("PostgreSQL rechazo la operacion: " + detail)
    return result.stdout.strip()


def read_state():
    raw = pg("""BEGIN READ ONLY;
SET LOCAL statement_timeout = '15s';
SELECT row_to_json(s) FROM (
 SELECT id, revision, payload, updated_at FROM offers_workspace_state WHERE id=1
) s;
COMMIT;
""")
    exigir(bool(raw), "No existe el estado activo de ofertas.")
    return json.loads(raw)


def commit_sql(before, after, now, changes):
    encoded = base64.b64encode(json.dumps(after, ensure_ascii=False, separators=(",", ":")).encode()).decode()
    summary = "Correccion autorizada Europa 17 dias: " + json.dumps(changes, ensure_ascii=False, separators=(",", ":"))
    note = base64.b64encode(summary.encode()).decode()
    md5 = hashlib.md5(before["payload"].encode()).hexdigest()
    revision = before["revision"]
    exigir(type(revision) is int and revision >= 0, "Revision invalida.")
    # El timestamp se genera aqui, nunca se interpola una entrada del usuario.
    datetime.fromisoformat(now)
    return f"""BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '20s';
DO $repair$
DECLARE old offers_workspace_state%ROWTYPE;
 value text := convert_from(decode('{encoded}', 'base64'), 'UTF8');
BEGIN
 IF NOT pg_try_advisory_xact_lock(894612) THEN
  RAISE EXCEPTION 'Hay un guardado de Ofertas en curso; sin cambios';
 END IF;
 SELECT * INTO STRICT old FROM offers_workspace_state WHERE id=1 FOR UPDATE;
 IF old.revision <> {revision} OR md5(old.payload) <> '{md5}' THEN
  RAISE EXCEPTION 'El estado cambio desde la lectura; sin cambios';
 END IF;
 UPDATE offers_workspace_state
 SET payload=value, revision=old.revision+1, updated_at='{now}'
 WHERE id=1 AND revision={revision};
 IF NOT FOUND THEN RAISE EXCEPTION 'Conflicto de version; sin cambios'; END IF;
 INSERT INTO offers_audit_history
 (revision, actor, actor_id, action, created_at, payload, summary)
 VALUES (old.revision+1, 'Mantenimiento autorizado desde VPS',
 'ops-europa-17-20261218', 'CORRECCION_EUROPA_17', '{now}', value,
 convert_from(decode('{note}', 'base64'), 'UTF8'));
END $repair$;
COMMIT;
"""


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--aplicar", action="store_true")
    parser.add_argument("--self-test", action="store_true")
    args = parser.parse_args()
    if args.self_test:
        result = unittest.TextTestRunner(verbosity=2).run(unittest.defaultTestLoader.loadTestsFromTestCase(Tests))
        return 0 if result.wasSuccessful() else 1
    now = datetime.now(timezone.utc).isoformat(timespec="milliseconds").replace("+00:00", "Z")
    before = read_state()
    original = json.loads(before["payload"])
    after, changes = plan(original, now)
    print("OFERTA:", OFFER, "| REVISION:", before["revision"])
    print(json.dumps(changes, ensure_ascii=False, indent=2))
    mostrar_periodos(after)
    if not changes:
        print("No quedan valores antiguos coincidentes por corregir. Sin escrituras.")
        return 0
    if not args.aplicar:
        print("VISTA PREVIA. Para guardar, ejecutar con --aplicar.")
        return 0
    folder = Path.home() / "avioa-respaldos" / "europa-17"
    folder.mkdir(parents=True, exist_ok=True, mode=0o700)
    backup = folder / ("antes_" + datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ") + "_" + uuid.uuid4().hex[:8] + ".json")
    saved = {"sourceCommit": SOURCE, "before": before, "changes": changes}
    raw = json.dumps(saved, ensure_ascii=False, indent=2)
    fd = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        f.write(raw)
        f.flush()
        os.fsync(f.fileno())
    exigir(json.loads(backup.read_text(encoding="utf-8")) == saved, "El respaldo no paso la verificacion.")
    print("RESPALDO VALIDADO:", backup, flush=True)
    try:
        pg(commit_sql(before, after, now, changes))
    except subprocess.TimeoutExpired:
        raise Detenido("Se perdio la confirmacion de la transaccion. Revisar el estado antes de reintentar.") from None
    current = read_state()
    actual = json.loads(current["payload"])
    _, remaining = plan(actual, now)
    exigir(not remaining, "La verificacion encontro ajustes pendientes; revisar el respaldo.")
    if current["revision"] == before["revision"] + 1:
        exigir(actual == after, "El resultado no coincide con el ajuste preparado.")
    else:
        print("Hubo un guardado posterior; no reaparecieron los valores antiguos.")
    print("CORRECCION APLICADA Y VERIFICADA. Revision:", current["revision"])
    print("P8: 15 noches. Solo se corrigen fechas antiguas coincidentes de P2; P14 se conserva.")
    print("Cambio registrado en el historial. Las fechas nuevas de Producto no se sobrescriben.")
    print("Sin reinicios, cambios de precios ni busquedas externas.")
    return 0


def fixture():
    return {"version": 2, "productoDefaults": {"BOG|EUR": OFFER}, "offers": [
        {"id": "OTRA", "arbitrario": {"conservar": True}},
        {"id": OFFER, "title": "EUROPA 17 dias 15 noches", "updatedAt": "anterior",
         "variants": [{"id": "v1", "price": 9999000, "periodId": OFFER + "-P8"}],
         "periods": [
             {"id": OFFER + "-P2", "nights": 15, "start": "2027-01-23", "end": "2027-01-08"},
             {"id": OFFER + "-P8", "nights": 14, "start": "2027-05-08", "end": "2027-05-24", "label": "17 dias / 15 noches"},
             {"id": OFFER + "-P14", "nights": 15, "start": "2027-07-31", "end": "2027-08-16",
              "extraDates": [{"id": "d1", "start": "2027-09-28", "end": "2027-09-13"}]}]}]}


class Tests(unittest.TestCase):
    def test_exact_fields_and_original_unchanged(self):
        data = fixture()
        original = copy.deepcopy(data)
        result, changes = plan(data, "2026-12-18T17:00:00.000Z")
        self.assertEqual(data, original)
        self.assertEqual(len(changes), 2)
        expected = copy.deepcopy(original)
        o = expected["offers"][1]
        o["periods"][0]["end"] = "2027-02-08"
        o["periods"][1]["nights"] = 15
        o["updatedAt"] = "2026-12-18T17:00:00.000Z"
        self.assertEqual(result, expected)

    def test_repeat_is_no_op(self):
        first, _ = plan(fixture(), "2026-12-18T17:00:00.000Z")
        second, changes = plan(first, "2026-12-18T18:00:00.000Z")
        self.assertEqual(changes, [])
        self.assertEqual(first, second)

    def test_new_product_date_is_preserved_while_other_fix_proceeds(self):
        data = fixture()
        data["offers"][1]["periods"][0]["end"] = "2027-03-08"
        result, changes = plan(data, "now")
        self.assertEqual(result["offers"][1]["periods"][0]["end"], "2027-03-08")
        self.assertEqual(result["offers"][1]["periods"][1]["nights"], 15)
        self.assertEqual(len(changes), 1)
        self.assertEqual(data["offers"][1]["periods"][1]["nights"], 14)

    def test_latest_p14_dates_preserved_even_if_calendar_days_differ(self):
        data = fixture()
        p14 = data["offers"][1]["periods"][2]
        p14["extraDates"][0].update(start="2027-09-28", end="2027-10-13", sourceText="04/09/2027 al 20/09/2027")
        result, changes = plan(data, "now")
        self.assertEqual(result["offers"][1]["periods"][2], p14)
        self.assertEqual(len(changes), 2)

    def test_wrong_nights_and_duplicate_offer_block(self):
        data = fixture()
        data["offers"][1]["periods"][1]["nights"] = 16
        with self.assertRaises(Detenido):
            plan(data, "now")
        data = fixture()
        data["offers"].append(copy.deepcopy(data["offers"][1]))
        with self.assertRaises(Detenido):
            plan(data, "now")

    def test_unresolved_source_dates_repaired_resolved_evidence_preserved(self):
        data = fixture()
        p = data["offers"][1]["periods"][0]
        historical = {"start": "2027-01-23", "end": "2027-01-08", "resolvedKey": "historico"}
        p["sourceDates"] = [copy.deepcopy(historical), {"start": "2027-01-23", "end": "2027-01-08"}]
        result, changes = plan(data, "now")
        dates = result["offers"][1]["periods"][0]["sourceDates"]
        self.assertEqual(dates[0], historical)
        self.assertEqual(dates[1]["end"], "2027-02-08")
        self.assertEqual(len(changes), 3)

    def test_commit_uses_shared_lock_cas_and_atomic_history(self):
        before = {"revision": 12, "payload": json.dumps(fixture())}
        after, changes = plan(fixture(), "2026-12-18T17:00:00.000Z")
        sql = commit_sql(before, after, "2026-12-18T17:00:00.000Z", changes)
        for fragment in ("BEGIN;", "FOR UPDATE", "pg_try_advisory_xact_lock(894612)",
                         "old.revision <> 12", "md5(old.payload)", "offers_audit_history", "COMMIT;"):
            self.assertIn(fragment, sql)


if __name__ == "__main__":
    try:
        sys.exit(main())
    except (Detenido, subprocess.TimeoutExpired, json.JSONDecodeError, OSError) as e:
        print("DETENIDO:", str(e), file=sys.stderr)
        sys.exit(1)
