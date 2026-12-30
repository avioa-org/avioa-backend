"""Eligibility and local evidence for the V6.4 worker. No network access."""
import datetime as dt
from contextlib import closing
from pathlib import Path
import sqlite3
from zoneinfo import ZoneInfo

TZ = ZoneInfo("America/Bogota")
DAILY = 600
RESERVE = 2700


def operating(t):
    return dt.time(7, 30) <= t.astimezone(TZ).time() < dt.time(21)


def remaining(paths, t, cap):
    if not operating(t):
        return 0
    day = t.astimezone(TZ).date()
    monthly = daily = 0
    for path in paths:
        with closing(sqlite3.connect(Path(path).resolve().as_uri()+"?mode=ro", uri=True, timeout=1)) as db:
            monthly += db.execute("SELECT count(*) FROM attempts WHERE month=?",
                                  (day.strftime("%Y-%m"),)).fetchone()[0]
            if path == paths[-1]:
                daily = db.execute("SELECT count(*) FROM attempts WHERE date(ts,'unixepoch','-5 hours')=?",
                                   (day.isoformat(),)).fetchone()[0]
    return max(0, min(DAILY-daily, min(cap, 90000)-monthly-RESERVE))


def capture(job, root, t, evaluate):
    """Only use a matching, independently dated ticket paired to a commercial package."""
    c = job["card"]
    if not job.get("reuse") or c.get("samples", 0) < 7 or c.get("warnings"):
        return
    try:
        day = t.astimezone(TZ).date().isoformat()
        def connect(path):
            db = sqlite3.connect(path.as_uri()+"?mode=ro", uri=True, timeout=1)
            db.row_factory = sqlite3.Row
            return closing(db)
        with connect(root/"cazador_ofertas/data/ofertas.db") as db:
            row = db.execute("""SELECT * FROM paquetes WHERE fecha_consulta=? AND origen=?
                AND destino_vuelo=? AND hotel_code=? AND ida=? AND regreso=? AND noches=?
                AND habitacion=? AND regimen=? AND moneda='COP' ORDER BY id DESC LIMIT 1""",
                (day, c["origin"], c["airport"], c["code"], c["departure"], c["returnDate"],
                 c["nights"], c["room"], c["board"])).fetchone()
        if not row or row["id"] != c["id"] or row["deeplink_hotel"] != c["hotelUrl"]:
            return
        with connect(root/"serpapi_vuelos/vuelos.db") as db:
            v = dict(db.execute("SELECT * FROM ofertas WHERE id=? AND habilitado_hotel=1",
                                (row["id_vuelo"],)).fetchone())
        stamp = dt.datetime.fromisoformat(v["visto_en"])
        if stamp.tzinfo is None:
            stamp = stamp.replace(tzinfo=dt.timezone.utc)
        if (stamp.astimezone(TZ).date().isoformat()!=day or not 0 <= (t-stamp).total_seconds() < 43200
                or (job.get("checked") and stamp <= dt.datetime.fromisoformat(job["checked"]))
                or v["precio"] != row["precio_vuelo"] or v["link"] != row["link_vuelo"]
                or v["link"] != c["flightUrl"] or not row["origen_detalle_tarifa"]):
            return
        data = dict(link=row["deeplink_hotel"], rates=[dict(room=c["room"],board=c["board"],
                    price=row["precio_hotel_total"])])
        result = evaluate(dict(c,alternatives=[]), v, data)
        if result.get("offer",{}).get("price") == c["price"]:
            return dict(result, checkedAt=stamp.isoformat(), trace=["Captura completa del cazador"])
    except (sqlite3.Error, KeyError, IndexError, ValueError, TypeError, OSError):
        # Missing or ambiguous evidence requires an independent verification.
        return
