BEGIN;
CREATE TABLE IF NOT EXISTS avioa_v62_alert (
 id text PRIMARY KEY, day date NOT NULL, card jsonb NOT NULL,
 created timestamptz NOT NULL DEFAULT now(), state text NOT NULL DEFAULT 'Nueva',
 actor text, version int NOT NULL DEFAULT 0, events jsonb NOT NULL DEFAULT '[]',
 CHECK (state IN ('Nueva','En revisión','Tarifa verificada','Oferta comercial creada','Descartada','Precio actualizado'))
);
CREATE INDEX IF NOT EXISTS avioa_v62_daily ON avioa_v62_alert(day DESC,created DESC);
CREATE TABLE IF NOT EXISTS avioa_v62_job (
 alert text REFERENCES avioa_v62_alert(id) ON DELETE CASCADE,
 hours smallint CHECK(hours IN (2,6,24,48)), due timestamptz NOT NULL,
 claimed timestamptz, finished timestamptz, result jsonb,
 PRIMARY KEY(alert,hours)
);
CREATE INDEX IF NOT EXISTS avioa_v62_due ON avioa_v62_job(due) WHERE finished IS NULL;
COMMIT;
