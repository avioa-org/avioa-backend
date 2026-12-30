#!/usr/bin/env bash
set -euo pipefail
umask 077
cd "$(dirname "$0")/../.."
unset AVIOA_V63 AVIOA_V63_LIVE
python3 -I -B scripts/v631/test.py
bash scripts/v63/ensayo.sh "$@"
echo 'OK V6.3.1 sin consultas reales ni publicación'
