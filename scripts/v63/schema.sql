BEGIN;
CREATE TABLE IF NOT EXISTS avioa_v63 (
 id text PRIMARY KEY, day date NOT NULL, candidate jsonb NOT NULL, verified jsonb,
 created timestamptz NOT NULL DEFAULT now(), due timestamptz NOT NULL DEFAULT now(),
 checked timestamptz, expires timestamptz, lease timestamptz, generation int NOT NULL DEFAULT 0,
 reported boolean NOT NULL DEFAULT false, failures int NOT NULL DEFAULT 0,
 phase text NOT NULL DEFAULT 'Pendiente', state text NOT NULL DEFAULT 'Nueva',
 version int NOT NULL DEFAULT 0, events jsonb NOT NULL DEFAULT '[]',
 CHECK (phase IN ('Pendiente','Disponible','Reportada','Reintento','Archivada')),
 CHECK (state IN ('Nueva','En revisión','Oferta comercial creada','Descartada'))
);
ALTER TABLE avioa_v63 ADD COLUMN IF NOT EXISTS retry_flight jsonb;
CREATE INDEX IF NOT EXISTS avioa_v63_due ON avioa_v63(reported DESC,due) WHERE phase <> 'Archivada';
CREATE OR REPLACE VIEW avioa_v63_live AS
 SELECT * FROM avioa_v63 WHERE phase='Disponible' AND NOT reported AND verified IS NOT NULL
 AND expires>now() AND created>now()-interval '24 hours'
 AND (candidate->>'departure')::date>(now() AT TIME ZONE 'America/Bogota')::date;

CREATE OR REPLACE FUNCTION avioa63_report(k text,v int,who text,reason text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE a avioa_v63;
BEGIN
 SELECT * INTO a FROM avioa_v63 WHERE id=k FOR UPDATE;
 IF NOT FOUND OR a.version<>v OR (NOT a.reported AND NOT EXISTS(SELECT FROM avioa_v63_live WHERE id=k))
 THEN RETURN false; END IF;
 IF EXISTS(SELECT FROM jsonb_array_elements(a.events) e WHERE e->>'actor'=who AND e->>'reportVersion'=v::text)
 THEN RETURN true; END IF;
 UPDATE avioa_v63 SET phase='Reportada',retry_flight=NULL,reported=true,expires=NULL,
 due=CASE WHEN reported THEN due ELSE now() END,
 generation=generation+CASE WHEN reported THEN 0 ELSE 1 END,
 lease=CASE WHEN reported THEN lease ELSE NULL END,
 failures=CASE WHEN reported THEN failures ELSE 0 END,
 events=events||jsonb_build_array(jsonb_build_object('at',now(),'actor',who,'state',reason,'reportVersion',v))
 WHERE id=k;
 RETURN true;
END $$;

CREATE OR REPLACE FUNCTION avioa63_claim() RETURNS jsonb LANGUAGE sql AS $$
 WITH picked AS (
 SELECT id FROM avioa_v63
 WHERE phase<>'Archivada' AND due<=now() AND (lease IS NULL OR lease<=now())
 AND created>now()-interval '24 hours'
 AND (candidate->>'departure')::date>(now() AT TIME ZONE 'America/Bogota')::date
 ORDER BY reported DESC,due,id LIMIT 1 FOR UPDATE SKIP LOCKED
 )
 UPDATE avioa_v63 a SET lease=now()+interval '30 minutes',generation=generation+1
 FROM picked WHERE a.id=picked.id
 RETURNING jsonb_build_object('id',a.id,'token',a.generation,'card',a.candidate,'day',a.day,'retryFlight',a.retry_flight);
$$;

CREATE OR REPLACE FUNCTION avioa63_finish(k text,g int,r jsonb) RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE a avioa_v63; status text:=r->>'status'; deadline timestamptz; good boolean:=false; alt jsonb; item jsonb;
BEGIN
 SELECT * INTO a FROM avioa_v63 WHERE id=k FOR UPDATE;
 IF NOT FOUND OR a.generation<>g OR a.lease IS NULL OR a.lease<=now() OR a.phase='Archivada'
 THEN RETURN false; END IF;
 IF status='Disponible' THEN
   good:=coalesce((r->'offer'->>'price')::numeric>0 AND
      (r->'offer'->>'price')::numeric*100<=(r->'offer'->>'previous')::numeric*85,false);
   IF NOT good THEN status:='Sin descuento'; END IF;
 END IF;
 IF a.created+interval '24 hours'<=now() THEN good:=false; status:='Vencida'; END IF;
 deadline:=least(a.created+interval '24 hours',
   (a.candidate->>'departure')::date::timestamp AT TIME ZONE 'America/Bogota',
   now()+CASE WHEN now()<a.created+interval '2 hours' THEN interval '30 minutes'
              WHEN now()<a.created+interval '6 hours' THEN interval '1 hour'
              WHEN now()<a.created+interval '12 hours' THEN interval '2 hours'
              ELSE interval '3 hours' END);
 UPDATE avioa_v63 SET phase=CASE WHEN good THEN 'Disponible'
   WHEN status='Error técnico' AND failures<3 THEN 'Reintento' ELSE 'Archivada' END,
 retry_flight=CASE WHEN status='Error técnico' AND failures<3 THEN r->'retryFlight' END,
 verified=CASE WHEN good THEN r->'offer' ELSE verified END,
 checked=CASE WHEN good THEN now() ELSE checked END,
 reported=CASE WHEN status='Error técnico' AND failures<3 THEN reported ELSE false END,
 expires=CASE WHEN good THEN deadline END,
 due=CASE WHEN good THEN deadline ELSE now()+interval '5 minutes'*(failures+1) END,
 failures=CASE WHEN good THEN 0 ELSE failures+1 END,lease=NULL,
 version=version+CASE WHEN status='Error técnico' THEN 0 ELSE 1 END,
 events=events||jsonb_build_array(jsonb_build_object('at',now(),'actor','Sistema','state',status,
 'price',r->'offer'->'price','rooms',r->'prices','detail',r->>'detail','trace',r->'trace'))
 WHERE id=k;
 -- A displaced, closed, reported or stale job cannot bypass the lease check above.
 IF status IN ('Disponible','Sin descuento','Habitación o régimen no confirmado')
    AND deadline>now() AND a.day=(now() AT TIME ZONE 'America/Bogota')::date THEN
   FOR alt IN SELECT value FROM jsonb_array_elements(coalesce(r->'additional','[]'::jsonb)) LOOP
     item:=alt->'offer';
     IF alt->>'id' ~ '^[0-9a-f]{64}$' AND alt->>'id'<>k
       AND (item->>'price')::numeric>0 AND (item->>'price')::numeric*100<=(item->>'previous')::numeric*85
       AND (item->>'samples')::int>=3 AND upper(item->>'board')<>upper(a.candidate->>'board')
       AND NOT EXISTS (SELECT 1 FROM unnest(array['origin','airport','code','departure','returnDate','nights','transfer']) t(field)
           WHERE item->>field IS NULL OR item->>field IS DISTINCT FROM a.candidate->>field)
       AND EXISTS (SELECT FROM jsonb_array_elements(a.candidate->'floors') f
         WHERE upper(f->>'room')=upper(regexp_replace(trim(item->>'room'),'[[:space:]]+',' ','g'))
         AND upper(f->>'board')=upper(regexp_replace(trim(item->>'board'),'[[:space:]]+',' ','g'))
         AND f->'previous'=item->'previous' AND f->'samples'=item->'samples') THEN
       INSERT INTO avioa_v63(id,day,candidate,verified,created,due,checked,expires,phase,events)
       VALUES(alt->>'id',a.day,item||jsonb_build_object('floors',a.candidate->'floors'),item,a.created,
        deadline,now(),deadline,'Disponible',jsonb_build_array(jsonb_build_object('at',now(),'actor','Sistema',
        'state','Alternativa verificada','price',item->'price')))
       ON CONFLICT DO NOTHING;
     END IF;
   END LOOP;
 END IF;
 RETURN true;
END $$;
COMMIT;
