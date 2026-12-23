(async () => {
  if (process.env.CAZADOR_SYNC_ENABLED !== 'true') {
    console.log('Conector del cazador desactivado por configuración');
    return;
  }
  const base = process.env.CAZADOR_API_URL,
    token = process.env.CAZADOR_API_TOKEN;
  if (!base || !token) throw Error('configuración incompleta');
  const response = await fetch(base.replace(/\/$/, '') + '/v1/capturas', {
    headers: { Authorization: 'Bearer ' + token },
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw Error('API HTTP ' + response.status);
  const data = await response.json();
  if (!Array.isArray(data.capturas)) throw Error('respuesta de API inválida');
  console.log('API del cazador: conexión autenticada OK');
})().catch(() => {
  console.error('Falló la comprobación de la API privada del cazador');
  process.exitCode = 1;
});
