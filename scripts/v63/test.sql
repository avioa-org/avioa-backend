BEGIN;
DO $$
DECLARE j jsonb; t int; fixture jsonb:=jsonb_build_object('departure',current_date+7);
 ok jsonb:='{"status":"Disponible","offer":{"price":850,"previous":1000}}';
BEGIN
 INSERT INTO avioa_v63(id,day,candidate) VALUES('one',current_date,fixture);
 IF EXISTS(SELECT FROM avioa_v63_live) THEN RAISE EXCEPTION 'Publicación prematura';END IF;
 j:=avioa63_claim();
 IF j IS NULL OR avioa63_claim() IS NOT NULL THEN RAISE EXCEPTION 'Reserva';END IF;
 PERFORM avioa63_finish('one',1,ok);
 IF (SELECT count(*) FROM avioa_v63_live)<>1 THEN RAISE EXCEPTION 'Primera verificación';END IF;
 UPDATE avioa_v63 SET due=now();
 j:=avioa63_claim();
 INSERT INTO avioa_v63(id,day,candidate,due) VALUES('two',current_date,fixture,now()-interval '1 hour');
 IF NOT avioa63_report('one',1,'ana','Precio mayor') THEN RAISE EXCEPTION 'Reporte';END IF;
 IF EXISTS(SELECT FROM avioa_v63_live) OR avioa63_finish('one',2,ok) THEN RAISE EXCEPTION 'Resultado viejo';END IF;
 j:=avioa63_claim();
 IF j->>'id' IS DISTINCT FROM 'one' THEN RAISE EXCEPTION 'Prioridad';END IF;
 PERFORM avioa63_report('one',1,'ana','Precio mayor');
 PERFORM avioa63_report('one',1,'luz','Precio mayor');
 IF (SELECT jsonb_array_length(events) FROM avioa_v63 WHERE id='one')<>3 THEN RAISE EXCEPTION 'Duplicado';END IF;
 IF avioa63_claim()->>'id' IS DISTINCT FROM 'two' THEN RAISE EXCEPTION 'Trabajo duplicado';END IF;
 IF NOT avioa63_finish('one',(j->>'token')::int,'{"status":"Error técnico"}') OR EXISTS(SELECT FROM avioa_v63_live)
 THEN RAISE EXCEPTION 'Fallo técnico';END IF;
 UPDATE avioa_v63 SET due=now() WHERE id='one';
 j:=avioa63_claim();
 PERFORM avioa63_finish('one',(j->>'token')::int,ok);
 IF (SELECT count(*) FROM avioa_v63_live)<>1 OR avioa63_report('one',1,'ana','Otro motivo') THEN RAISE EXCEPTION 'Versión';END IF;
 UPDATE avioa_v63 SET expires=now(),due=now() WHERE id='one';
 IF EXISTS(SELECT FROM avioa_v63_live) THEN RAISE EXCEPTION 'Vencimiento';END IF;
 j:=avioa63_claim();
 PERFORM avioa63_finish('one',(j->>'token')::int,'{"status":"Disponible","offer":{"price":851,"previous":1000}}');
 IF (SELECT phase FROM avioa_v63 WHERE id='one')<>'Archivada' THEN RAISE EXCEPTION 'Descuento insuficiente';END IF;
END $$;
ROLLBACK;
BEGIN;
DO $$
DECLARE fixture jsonb; item jsonb; reply jsonb; j jsonb; other text:=repeat('b',64);
BEGIN
 fixture:=jsonb_build_object('departure',current_date+9,'returnDate',current_date+12,
   'origin','MDE','airport','PUJ','code','MASTER-951537','transfer','with','nights',3,
   'board','SOLO HABITACION','room','Vista al mar',
   'floors','[{"room":"PISCINA","board":"TODO INCLUIDO","previous":4000000,"samples":46}]'::jsonb);
 item:=(fixture-'floors')||'{"room":"Piscina","board":"TODO INCLUIDO","previous":4000000,"samples":46,"price":3000000}'::jsonb;
 reply:=jsonb_build_object('status','Habitación o régimen no confirmado','additional',
   jsonb_build_array(jsonb_build_object('id',other,'offer',item),
     jsonb_build_object('id',repeat('c',64),'offer',item||'{"previous":9000000}'::jsonb)));
 INSERT INTO avioa_v63(id,day,candidate) VALUES('test',(now() AT TIME ZONE 'America/Bogota')::date,fixture);
 j:=avioa63_claim();
 PERFORM avioa63_finish('test',1,'{"status":"Error técnico","detail":"hotel · tiempo_agotado","retryFlight":{"at":1}}');
 UPDATE avioa_v63 SET due=now() WHERE id='test';
 j:=avioa63_claim();
 IF j->'retryFlight'->>'at' IS DISTINCT FROM '1' THEN RAISE EXCEPTION 'Reserva';END IF;
 IF avioa63_finish('test',1,reply) OR EXISTS(SELECT FROM avioa_v63_live) THEN RAISE EXCEPTION 'Obsoleto';END IF;
 PERFORM avioa63_finish('test',2,reply);
 IF (SELECT count(*) FROM avioa_v63_live)<>1 OR NOT EXISTS(SELECT FROM avioa_v63_live WHERE id=other)
 OR EXISTS(SELECT FROM avioa_v63 WHERE retry_flight IS NOT NULL)
 THEN RAISE EXCEPTION 'Alternativa incorrecta';END IF;
 PERFORM avioa63_report(other,0,'user','Precio mayor');
 IF EXISTS(SELECT FROM avioa_v63_live) THEN RAISE EXCEPTION 'Reporte';END IF;
END $$;
ROLLBACK;
