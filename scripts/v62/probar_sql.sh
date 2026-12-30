#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
image=postgres:16-alpine
docker image inspect "$image" >/dev/null 2>&1 || docker pull "$image"
id=$(docker run -d --rm --network none --cpus=0.5 --memory=384m --pids-limit=64 \
 --tmpfs /var/lib/postgresql/data:rw,size=128m -e POSTGRES_HOST_AUTH_METHOD=trust "$image" -c listen_addresses='')
trap 'docker rm -f "$id" >/dev/null 2>&1 || true' EXIT
for i in {1..60}; do
 if docker exec "$id" sh -c 'test "$(cat /proc/1/comm)" = postgres && pg_isready -U postgres' >/dev/null; then break; fi
 sleep 1
done
sql(){ docker exec -i "$id" psql -X -qAt -U postgres -v ON_ERROR_STOP=1 "$@"; }
sql < schema.sql
sql < schema.sql
sql <<'SQL'
INSERT INTO avioa_v62_alert(id,day,card) VALUES ('demo',current_date,jsonb_build_object('departure',current_date+7));
INSERT INTO avioa_v62_job(alert,hours,due) VALUES ('demo',2,now()-interval '1 minute');
SQL
stmt(){ python3 -I -B -c 'import sys;sys.path.insert(0,".");import worker;print(getattr(worker,sys.argv[1]))' "$1"; }
job=$(stmt CLAIM | sql)
token=$(python3 -c 'import sys,json;print(json.load(sys.stdin)["token"])' <<<"$job")
test -z "$(stmt CLAIM | sql)"
stmt FINISH | sql -v id=demo -v h=2 -v token="$token" -v result='{"initial":200,"price":220}'
test "$(sql -c 'select state,version from avioa_v62_alert')" = 'Precio actualizado|1'
echo "OK PostgreSQL temporal, bloqueo y cambio de precio"
