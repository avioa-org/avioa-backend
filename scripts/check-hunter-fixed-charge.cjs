'use strict';
// Read-only. Run inside the existing backend container; never print credentials.
(async()=>{
  const base=process.env.CAZADOR_API_URL,token=process.env.CAZADOR_API_TOKEN;
  if(!base||!token)throw Error('Falta configuración de la API del cazador en este entorno.');
  const url=new URL(base.replace(/\/+$/,'')+'/v1/paquetes');
  url.search=new URLSearchParams({after_id:'0',limit:'1'}).toString();
  const response=await fetch(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Error('API del cazador: HTTP '+response.status);
  const page=await response.json();
  if(page.tipo!=='avioa_cazador_sqlite_readonly'||!Array.isArray(page.ofertas)||page.ofertas.length!==1)
    throw Error('No se recibió una tarifa para comprobar el contrato.');
  const row=page.ofertas[0],charge=row.cargo_fijo_vuelo;
  if(!Object.hasOwn(row,'cargo_fijo_vuelo'))
    throw Error('La API omite cargo_fijo_vuelo. Adaptar su SELECT/serialización antes de activar el cargo en vuelos.');
  if(typeof charge!=='number'||![0,125000,250000].includes(charge)||Number(row.precio_vuelo)<=charge)
    throw Error('La API devuelve un cargo fijo incompatible.');
  console.log('CONTRATO VERIFICADO: cargo_fijo_vuelo llega desde SQLite a la API.');
  console.log('Solo lectura. Sin cotizaciones, escrituras, sincronizaciones ni reinicios.');
})().catch(error=>{console.error(error instanceof TypeError?'No se pudo consultar la API del cazador.':error.message);process.exitCode=1;});
