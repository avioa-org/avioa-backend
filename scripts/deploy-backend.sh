#!/bin/sh
# Invoked from the deployment directory with a pinned local image ID.
set -eu
image=${1:?image}
app=${2:?service}
network=${3:?network}
ip=${4:?ip}
port=${5:?port}
envfile=.env.production
lock=".deploy-$app.lock"
backup="$app-before-deploy-$(date +%Y%m%d-%H%M%S)-$$"
runner="$app-migrator"
old=''
candidate=''
restore=no
mkdir "$lock" || { echo 'Despliegue en curso o interrumpido. Revisar el bloqueo.' >&2; exit 1; }
finish() {
  rc=$?
  trap - EXIT HUP INT TERM
  set +e
  if [ "$rc" -ne 0 ]; then
    if [ -n "$candidate" ]; then
      docker update --restart=no "$candidate" >/dev/null
      docker rm -f "$candidate" >/dev/null || restore=no
    fi
    if [ "$restore" = yes ]; then
      # Only a previously guarded image, with NO migration attempted in this run.
      if docker rename "$old" "$app" && docker start "$old" &&
         wait_healthy "$old" && docker update --restart=unless-stopped "$old" >/dev/null; then
        echo 'Reversión sin migración completada.'
      else
        docker stop --timeout 30 "$old" >/dev/null
        echo 'No se pudo verificar la reversión. Servicio detenido.' >&2
      fi
    else
      echo 'No se iniciará ninguna versión anterior. Revisar el estado antes de reintentar.' >&2
    fi
  fi
  rmdir "$lock" || rc=1
  exit "$rc"
}
trap finish EXIT
trap 'exit 1' HUP INT TERM

wait_healthy() {
  attempt=0
  while [ "$attempt" -lt 24 ]; do
    state=$(docker inspect -f '{{.State.Running}}:{{if .State.Health}}{{.State.Health.Status}}{{else}}missing{{end}}' "$1") || return 1
    case "$state" in
      true:healthy) return 0 ;;
      true:starting) sleep 5 ;;
      *) return 1 ;;
    esac
    attempt=$((attempt + 1))
  done
  return 1
}

inspect_instances() {
  # The VPS runs one instance. Reject active siblings and restartable archives.
  list=$(docker ps -a --no-trunc --format '{{.ID}} {{.Names}} {{.Image}}')
  while read -r id name ref; do
    [ -n "$id" ] || continue
    case "$name" in
      "$runner") echo 'Ya hay un proceso de migración' >&2; exit 1 ;;
      "$app") old=$id; continue ;;
      "$app"-*|"$app"_*) ;;
      *) case "$ref" in */"$app":*|*/"$app"@*) ;; *) continue ;; esac ;;
    esac
    state=$(docker inspect -f '{{.State.Status}}:{{.HostConfig.RestartPolicy.Name}}' "$id")
    case "$state" in
      exited:no|created:no) ;;
      exited:unless-stopped) docker update --restart=no "$id" >/dev/null ;;
      *) echo "Revisar réplica o respaldo $name antes de migrar" >&2; exit 1 ;;
    esac
  done <<EOF
$list
EOF
}

run_job() {
  docker run --rm --name "$runner" --network "$network" --env-file "$envfile" \
    -e TZ=America/Bogota "$image" "$@"
}

test -r "$envfile"
docker network inspect "$network" >/dev/null
docker run --rm --network none "$image" sh -ec 'test -x ./node_modules/.bin/prisma && test -r ./prisma.config.mjs && test -r ./entrypoint.prod.sh && test -r dist/src/main.js'
inspect_instances
plan=$(run_job node scripts/check-deploy-schema.cjs --plan)
case "$plan" in ready|migrate) ;; *) exit 1 ;; esac
if [ -n "$old" ]; then
  guard=$(docker inspect -f '{{index .Config.Labels "io.avioa.schema-guard"}}' "$old")
  previous=$(docker inspect -f '{{.State.Running}}' "$old")
  docker update --restart=no "$old" >/dev/null
  docker stop --timeout 30 "$old" >/dev/null
  test "$(docker inspect -f '{{.State.Status}}:{{.HostConfig.RestartPolicy.Name}}' "$old")" = exited:no
  docker rename "$old" "$backup"
  echo "Contenedor detenido sin reinicio automático: $backup"
  if [ "$plan" = ready ] && [ "$guard" = v1 ] && [ "$previous" = true ]; then
    restore=yes
  fi
fi

if [ "$plan" = migrate ]; then
  restore=no
  inspect_instances
  if [ -n "$old" ]; then
    test "$(docker inspect -f '{{.State.Status}}' "$old")" = exited
  fi
  echo 'Servicio anterior detenido. Comenzando migración exclusiva.'
  run_job ./node_modules/.bin/prisma migrate deploy --config prisma.config.mjs
fi
run_job node scripts/check-deploy-schema.cjs

candidate=$(docker create --name "$app" --label io.avioa.schema-guard=v1 \
  --network "$network" --ip "$ip" --restart=no --env-file "$envfile" \
  -e TZ=America/Bogota -p "$port:3000" -v "$(pwd)/logs:/usr/src/app/logs" "$image")
docker start "$candidate" >/dev/null
wait_healthy "$candidate" || { echo 'Falló la salud del backend.' >&2; exit 1; }
docker exec "$candidate" node scripts/check-deploy-connector.cjs
docker update --restart=unless-stopped "$candidate" >/dev/null
echo 'Backend verificado y activo.'
