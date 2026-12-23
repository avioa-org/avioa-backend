BEGIN;
SET LOCAL lock_timeout='8s';
LOCK users, password_permission, password_vault, cesantias_request IN ACCESS EXCLUSIVE MODE;

CREATE FUNCTION area_key(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS $$
 SELECT upper(btrim(regexp_replace($1,'[[:space:]]+',' ','g')))
$$;
CREATE TABLE areas (
 area_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 code text NOT NULL UNIQUE, name text NOT NULL UNIQUE CHECK(name=area_key(name) AND name<>''),
 is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE users ADD COLUMN area_id uuid REFERENCES areas ON DELETE RESTRICT;
ALTER TABLE password_permission ADD COLUMN area_id uuid REFERENCES areas ON DELETE RESTRICT;
ALTER TABLE cesantias_request ADD COLUMN area_id uuid REFERENCES areas ON DELETE RESTRICT;
CREATE INDEX users_area_id_idx ON users(area_id);
CREATE INDEX password_permission_area_id_idx ON password_permission(area_id);
CREATE TABLE password_permission_exceptions (
 exception_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id text NOT NULL REFERENCES users(user_id) ON DELETE CASCADE,
 vault_id text NOT NULL REFERENCES password_vault(password_vault_id) ON DELETE CASCADE,
 area_id uuid NOT NULL REFERENCES areas ON DELETE RESTRICT,
 reason text NOT NULL, created_by text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 revoked_at timestamptz
);
CREATE UNIQUE INDEX active_exception ON password_permission_exceptions(user_id,vault_id,area_id) WHERE revoked_at IS NULL;
CREATE TABLE area_audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), area_id uuid NOT NULL REFERENCES areas ON DELETE RESTRICT,
 actor text NOT NULL, action text NOT NULL, detail jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
);

-- Preserve exact inherited grants independently of ownership and direct grants.
CREATE TEMP TABLE previous_grants ON COMMIT DROP AS
 SELECT u.user_id,p.vault_id,p.can_view,p.can_edit,p.can_delete,p.can_admin
 FROM users u JOIN password_permission p ON p.department=u.area;
CREATE TEMP TABLE direct_grants ON COMMIT DROP AS SELECT * FROM password_permission WHERE user_id IS NOT NULL;
INSERT INTO areas(name,code)
 SELECT label,trim(both '_' from regexp_replace(translate(label,'ÁÉÍÓÚÑ','AEIOUN'),'[^A-Z0-9]+','_','g'))
 FROM (SELECT area_key(area) label FROM users UNION SELECT area_key(department) FROM password_permission) names
 WHERE label<>'';
UPDATE users u SET area_id=a.area_id,area=a.name FROM areas a WHERE area_key(u.area)=a.name;
UPDATE users SET area=null WHERE area_id IS NULL AND area IS NOT NULL;
UPDATE cesantias_request c SET area_id=a.area_id FROM areas a WHERE area_key(c.area)=a.name;
UPDATE password_permission p SET area_id=a.area_id,department=a.name FROM areas a WHERE area_key(p.department)=a.name;
DO $$ BEGIN
 IF EXISTS(SELECT FROM password_permission WHERE department IS NOT NULL AND (user_id IS NOT NULL OR area_id IS NULL))
 OR EXISTS(SELECT FROM password_permission WHERE area_id IS NOT NULL GROUP BY vault_id,area_id
 HAVING count(distinct (can_view,can_edit,can_delete,can_admin))>1)
 THEN RAISE EXCEPTION 'Ambiguous area grants. Manual review required'; END IF;
END $$;
INSERT INTO password_permission_exceptions(user_id,vault_id,area_id,reason,created_by)
 SELECT DISTINCT u.user_id,p.vault_id,u.area_id,'Migración de áreas','migration'
 FROM users u JOIN password_permission p USING(area_id)
 WHERE NOT EXISTS(SELECT FROM previous_grants g WHERE g.user_id=u.user_id AND g.vault_id=p.vault_id);
DELETE FROM password_permission p USING password_permission q
 WHERE p.vault_id=q.vault_id AND p.area_id=q.area_id AND p.password_permission_id>q.password_permission_id;
CREATE UNIQUE INDEX password_permission_vault_id_area_id_key ON password_permission(vault_id,area_id);
CREATE TEMP TABLE migrated_grants ON COMMIT DROP AS
 SELECT u.user_id,p.vault_id,p.can_view,p.can_edit,p.can_delete,p.can_admin
 FROM users u JOIN password_permission p USING(area_id)
 WHERE NOT EXISTS(SELECT FROM password_permission_exceptions e WHERE e.user_id=u.user_id AND e.vault_id=p.vault_id AND e.area_id=p.area_id AND e.revoked_at IS NULL);
DO $$ BEGIN
 IF EXISTS(TABLE previous_grants EXCEPT TABLE migrated_grants) OR EXISTS(TABLE migrated_grants EXCEPT TABLE previous_grants)
 OR EXISTS(TABLE direct_grants EXCEPT SELECT * FROM password_permission WHERE user_id IS NOT NULL)
 OR EXISTS(SELECT * FROM password_permission WHERE user_id IS NOT NULL EXCEPT TABLE direct_grants)
 THEN RAISE EXCEPTION 'Vault access changed'; END IF;
END $$;
INSERT INTO area_audit(area_id,actor,action,detail) SELECT area_id,'migration','CREATE',to_jsonb(a) FROM areas a;

-- Keep legacy clients and imports synchronized. IDs take precedence on explicit reassignment.
CREATE FUNCTION sync_area() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE label text; item areas; key text;
BEGIN
 key:=TG_ARGV[0];
 label:=nullif(area_key(to_jsonb(NEW)->>key),'');
 IF TG_OP='UPDATE' AND NEW.area_id IS NOT DISTINCT FROM OLD.area_id AND (to_jsonb(NEW)->>key) IS DISTINCT FROM (to_jsonb(OLD)->>key) THEN
   NEW.area_id:=null;
 ELSIF TG_OP='UPDATE' AND NEW.area_id IS NULL AND OLD.area_id IS NOT NULL THEN label:=null;
 END IF;
 IF NEW.area_id IS NOT NULL OR label IS NOT NULL THEN
   SELECT * INTO item FROM areas WHERE CASE WHEN NEW.area_id IS NULL THEN name=label ELSE area_id=NEW.area_id END;
   IF NOT FOUND OR (NOT item.is_active AND (TG_OP='INSERT' OR OLD.area_id IS DISTINCT FROM item.area_id)) THEN
     RAISE EXCEPTION 'Unknown or inactive area';
   END IF;
   NEW.area_id:=item.area_id;
 END IF;
 NEW:=jsonb_populate_record(NEW,jsonb_build_object(key,item.name));
 RETURN NEW;
END $$;
CREATE TRIGGER sync_user_area BEFORE INSERT OR UPDATE OF area,area_id ON users FOR EACH ROW EXECUTE FUNCTION sync_area('area');
CREATE TRIGGER sync_permission_area BEFORE INSERT OR UPDATE OF department,area_id ON password_permission FOR EACH ROW EXECUTE FUNCTION sync_area('department');
ALTER TABLE password_permission ADD CONSTRAINT permission_single_target CHECK ((user_id IS NULL) <> (area_id IS NULL));
CREATE FUNCTION rename_area() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 UPDATE users SET area=NEW.name WHERE area_id=NEW.area_id;
 UPDATE password_permission SET department=NEW.name WHERE area_id=NEW.area_id;
 RETURN NEW;
END $$;
CREATE TRIGGER rename_area AFTER UPDATE OF name ON areas FOR EACH ROW EXECUTE FUNCTION rename_area();
COMMIT;
