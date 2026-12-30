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
sql < test.sql && echo "OK V6.4 PostgreSQL temporal, reportes, prioridad, caducidad y concurrencia"
