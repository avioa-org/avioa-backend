#!/bin/sh
set -eu
node scripts/check-deploy-schema.cjs
exec node dist/src/main.js
