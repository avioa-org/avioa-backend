#!/usr/bin/env bash
# Ejecutar en una exportación limpia de la rama, sin archivos privados.
set -euo pipefail
cd "$(dirname "$0")/.."
[[ -f Dockerfile.prod && ! -e .git && ! -e .env.production ]] || exit 1
mcp=sha256:76dde4990fd7ac84df37fb399a61e5f4e1b1b91d6f772d80089708953cbbe8a5
[[ $(docker inspect -f '{{.Image}}' avioa-offers-mcp) == "$mcp" ]] || {
  echo 'Cambió la imagen MCP en ejecución. Verificar antes de continuar.'; exit 1;
}
echo '=== Montajes de configuración Nginx ==='
docker inspect -f '{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}' nginx | grep -F '/etc/nginx' || true
docker exec nginx nginx -T 2>/dev/null | awk '/^# configuration file / {f=$4} /location.*\/mcp\/ofertas/ {print f,$0}'
echo '=== Prueba MCP sin red externa ni secretos reales ==='
docker run --rm --network none --read-only --cap-drop ALL --security-opt no-new-privileges \
  -i "$mcp" node --input-type=module <<'JS'
import { randomBytes, createHash } from 'node:crypto';
import { once } from 'node:events';
import assert from 'node:assert/strict';
import { loadConfig } from './src/config.mjs';
import { createHttpServer } from './src/http.mjs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const key = () => randomBytes(32).toString('base64url');
const api = key(), client = key();
const cfg = loadConfig({}, p => p.endsWith('.sha256') ? createHash('sha256').update(client).digest('hex') : api);
const http = createHttpServer(cfg, async () => { throw Error('API deshabilitada en prueba'); }, () => {});
const sdk = new Client({name:'claude-pilot-test',version:'1.0.0'});
const url = new URL('http://127.0.0.1:8792/mcp/ofertas');
const deadline = setTimeout(() => process.exit(2), 30000);
try {
  http.listen(8792,'127.0.0.1');
  await once(http,'listening');
  for (const wrong of [key(),api]) {
    const res = await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+wrong}});
    assert.equal(res.status,401);
    await res.body.cancel();
  }
  await sdk.connect(new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+client}}}));
  const {tools} = await sdk.listTools();
  assert.equal(tools.length,9);
  assert.ok(tools.some(t => t.name === 'avioa_buscar_ofertas'));
  console.log('MCP OK | 401 para token ajeno y token REST | 9 herramientas');
} finally {
  await sdk.close().catch(()=>{});
  await http.shutdown();
  clearTimeout(deadline);
}
JS
echo '=== Compilación Nest y pruebas de credenciales ==='
image="avioa-claude-check:local-$$"
docker build --target builder -f Dockerfile.prod -t "$image" .
trap 'docker image rm "$image" >/dev/null || true' EXIT
docker run --rm --network none --read-only --tmpfs /tmp:rw,nosuid,nodev \
  -e NODE_ENV=test "$image" node --import tsx --test tests/offers-query/claude-pilot.test.cjs
echo 'VALIDACIÓN AISLADA OK'
