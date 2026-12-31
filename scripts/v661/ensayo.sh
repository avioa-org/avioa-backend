#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
P=/opt/infra/projects/cazador_ofertas/.venv/bin/python
D="$HOME/.avioa-v661"
mkdir -p "$D"
unset AVIOA_V64_LIVE
case "${1:-pruebas}" in
 pruebas)
    "$P" -I -B test.py
    "$P" -I -B ui.py | docker run --rm -i --pull=never --network none --cpus=.5 --memory=192m node:24-alpine node --input-type=module --check
    echo "OK V6.6.1 · sin proveedores ni publicación"
    ;;
 plan|real|status|observar|revisado) exec ionice -c3 nice -n 15 "$P" -I -B -u pilot.py "$@" ;;
 abrir)
    nohup nice -n 15 "$P" -I -B -u server.py </dev/null >>"$D/server.log" 2>&1 &
    pid=$!
    sleep 2
    kill -0 "$pid" || { tail -8 "$D/server.log"; exit 1; }
    echo "Vista privada PID $pid"
    bash ensayo.sh enlace ;;
 vista)
    exec ionice -c3 nice -n 15 "$P" -I -B -u server.py ;;
 enlace)
    printf 'http://127.0.0.1:18667/#%s\n' "$(cat "$D/key")" ;;
 pausa) touch "$D/pause" ;;
 reanudar) rm -f "$D/pause" ;;
 *) exit 2 ;;
esac
