#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")"
P=/opt/infra/projects/cazador_ofertas
python3 -B test.py
if [[ ${1:-} == pruebas ]]; then exit 0; fi
result=$(ionice -c3 nice -n 15 "$P/.venv/bin/python" -I -B catalogo.py)
echo "$result"
file=$(sed -n 's/^CATALOGO //p' <<<"$result")
test -s "$file"
install -m 600 "$file" "$HOME/AVIOA_Catalogo_V653.html"
echo "Vista privada en $HOME/AVIOA_Catalogo_V653.html"
