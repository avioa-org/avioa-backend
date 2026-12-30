#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
unset AVIOA_V63_LIVE AVIOA_V63
python3 -I -B scripts/v63/test_worker.py
bash scripts/v63/probar_sql.sh
if (( $# )); then
  bash scripts/v62/ensayo.sh "$@"
fi
echo 'OK V6.3 ensayo sin consultas a proveedores ni modificaciones de producción'
