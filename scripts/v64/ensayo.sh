#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
unset AVIOA_V64 AVIOA_V64_LIVE AVIOA_V63 AVIOA_V63_LIVE
python3 -I -B scripts/v64/test.py
python3 -I -B scripts/v631/test.py
python3 -I -B scripts/v63/test_worker.py
bash scripts/v64/probar_sql.sh
if (( $# )); then
  bash scripts/v62/ensayo.sh "$@"
fi
echo "OK V6.4 sin proveedores reales, despliegue ni publicaciones"
