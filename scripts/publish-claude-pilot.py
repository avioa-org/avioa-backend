"""Publicación acotada del piloto. No se leen las credenciales de otros clientes."""
import hashlib, os, re, stat, subprocess, sys, tempfile, time
from pathlib import Path
from datetime import datetime, timezone
root=Path('/etc/avioa-claude-piloto')
conf=Path('/opt/infra/nginx/conf.d/avioa-backend.conf')
pilot='avioa-offers-mcp-claude'
image='sha256:76dde4990fd7ac84df37fb399a61e5f4e1b1b91d6f772d80089708953cbbe8a5'
release='c4069690725e26e4d40df41cffb9be3ed3819b8f'
url='https://api.avioa.cloud/mcp/ofertas-claude'
def check(ok,msg):
    if not ok: raise SystemExit(msg)
def docker(*args,data=None):
    return subprocess.check_output(['docker',*args],input=data,timeout=95).decode().strip()
def inspect(name,fmt):
    return docker('inspect','-f',fmt,name)
def healthy(name):
    return inspect(name,'{{.State.Health.Status}}')=='healthy'
def secret(name):
    p=root/name
    st=p.lstat()
    check(stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode & 0o077,'Permisos inesperados')
    s=p.read_bytes().strip()
    check(re.fullmatch(rb'[A-Za-z0-9_-]{43,128}',s),'Token inválido')
    return s
def patched(tools,http,until):
    for prev,new in [
      ('Si no hay ofertas compatibles, usa la herramienta de cotización en vivo del MCP de Quantum.',
       'Antes de informar precios consulta el catálogo y verifica la opción, fecha, origen, moneda y ocupación. Si falla la consulta o falta una opción compatible, no inventes ni reutilices precios. Ofrece validación con un asesor.'),
      ('Cero resultados compatibles: cotizador en vivo de Quantum.', 'Si no hay coincidencias, ofrece revisión con un asesor.'),
      ('Cotizar con el MCP de Quantum manteniendo los criterios del cliente.', 'Solicitar verificación humana manteniendo los criterios del cliente.')]:
        tools=tools.replace(prev,new)
    check('quantum' not in tools.lower() and 'Antes de informar precios' in tools,'Versión del MCP distinta. Revisar instrucciones.')
    key='if (!authenticated(req.headers.authorization, config.clientHash))'
    check(http.count(key)==1,'Revisar versión del servidor HTTP')
    return tools,http.replace(key,"if (!(Date.now() < Date.parse('"+until+"')) || !authenticated(req.headers.authorization, config.clientHash))")
location=r'''location = /mcp/ofertas-claude {
        resolver 127.0.0.11 valid=15s ipv6=off;
        set $claude_ofertas_upstream avioa-offers-mcp-claude:8792;
        proxy_pass http://$claude_ofertas_upstream/mcp/ofertas;
        proxy_http_version 1.1;
        proxy_set_header Host api.avioa.cloud;
        proxy_set_header Authorization $http_authorization;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header Connection "";
        proxy_buffering off;
        proxy_cache off;
        proxy_read_timeout 30s;
        proxy_send_timeout 30s;
        client_max_body_size 64k;
        access_log off;
    }

    '''
def render(raw):
    check('/mcp/ofertas-claude' not in raw,'La ruta ya existe. No se sobrescribe.')
    found=list(re.finditer(r'(?m)^[ \t]*(location[ \t]+=[ \t]+/mcp/ofertas[ \t]*\{)',raw))
    check(len(found)==1,'No se identificó una sola ruta base')
    i=found[0].start(1)
    return raw[:i]+location+raw[i:]
def replace(before,after):
    st=conf.lstat()
    check(stat.S_ISREG(st.st_mode),'Configuración no regular')
    with tempfile.NamedTemporaryFile(dir=conf.parent,delete=False) as f:
        tmp=Path(f.name)
        f.write(after)
        f.flush()
        os.fchown(f.fileno(),st.st_uid,st.st_gid)
        os.fchmod(f.fileno(),stat.S_IMODE(st.st_mode))
        os.fsync(f.fileno())
    try:
        check(conf.read_bytes()==before,'Cambios simultáneos de Nginx. Revisar.')
        os.replace(tmp,conf)
    finally: tmp.unlink(missing_ok=True)
probe=r"""
import {readFileSync} from 'node:fs';
import {randomBytes} from 'node:crypto';
import {Client} from '@modelcontextprotocol/sdk/client/index.js';
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js';
const client=new Client({name:'piloto-claude',version:'1.0.0'});
const url=new URL(process.argv[1]);
let stage='401';
const timer=setTimeout(()=>process.exit(1),60000);
try {
  const invalid=await fetch(url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+randomBytes(32).toString('base64url')}});
  await invalid.body?.cancel();
  if(invalid.status!==401) throw Error();
  stage='initialize';
  const key=readFileSync(0,'utf8').trim();
  await client.connect(new StreamableHTTPClientTransport(url,{requestInit:{redirect:'error',headers:{Authorization:'Bearer '+key}}}));
  stage='tools/list';
  const {tools}=await client.listTools();
  if(tools.length!==9||/quantum/i.test(JSON.stringify(tools)+(client.getInstructions?.()||''))) throw Error();
  stage='avioa_buscar_ofertas';
  const answer=await client.callTool({name:stage,arguments:{limit:3}});
  const data=answer.structuredContent;
  if(answer.isError||!Array.isArray(data?.ofertas)) {
    if(Number.isInteger(data?.http)) console.error('HTTP API',data.http);
    throw Error();
  }
  console.log('401 OK | 9 herramientas | ofertas recibidas:',data.ofertas.length,'| con precio desde:',data.ofertas.filter(o=>o.precio_desde!=null).length);
  if(!data.ofertas.some(o=>o.precio_desde!=null)) throw Error();
} catch { console.error('Prueba fallida en',stage); process.exitCode=1; }
finally { await client.close().catch(()=>{}); clearTimeout(timer); }
"""
def test(endpoint):
    print(docker('exec','-i',pilot,'node','--input-type=module','-e',probe,endpoint,data=secret('mcp-token')),flush=True)
def reload():
    docker('exec','nginx','nginx','-t')
    docker('exec','nginx','nginx','-s','reload')
    time.sleep(2)
def main():
    check(os.geteuid()==0 and sys.argv[1:]==['--publicar'],'Ejecutar con sudo y --publicar')
    os.umask(0o077)
    check(root.resolve()==root and root.stat().st_uid==0 and not root.stat().st_mode&0o077,'Directorio inseguro')
    check(inspect('avioa-backend','{{.Config.Image}}').endswith(':'+release) and healthy('avioa-backend'),'No se detectó el backend esperado y saludable')
    check(inspect(pilot,'{{.Image}}')==image and healthy(pilot),'Revisar MCP privado')
    check(healthy('avioa-offers-mcp'),'Revisar estado del servicio existente')
    api,client=secret('api-token'),secret('mcp-token')
    check(api!=client,'Credenciales repetidas')
    until=verify(api)
    check(re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ',until) and datetime.strptime(until,'%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=timezone.utc)>datetime.now(timezone.utc),'Revisar vencimiento')
    tools,http=patched(*(docker('exec',pilot,'cat','/app/src/'+f+'.mjs') for f in ['tools','http']),until)
    old=conf.read_bytes()
    new=render(old.decode()).encode()
    docker('exec','nginx','nginx','-t')
    run=Path(tempfile.mkdtemp(prefix='publicacion-',dir=root))
    print('Respaldo privado:',run,flush=True)
    (run/'anterior.conf').write_bytes(old)
    args=[]
    for label,value,dest in [('tools',tools.encode(),'/app/src/tools.mjs'),('http',http.encode(),'/app/src/http.mjs'),('api',api,'/run/secrets/offers-api-token'),('hash',hashlib.sha256(client).hexdigest().encode(),'/run/secrets/mcp-client-token.sha256')]:
        p=run/label
        p.write_bytes(value)
        os.chown(p,0,1000)
        p.chmod(0o440)
        args.extend(['-v',str(p)+':'+dest+':ro'])
    previous=pilot+'-prev-'+run.name.split('-')[-1]
    cid=None
    changed=False
    docker('rename',pilot,previous)
    try:
        cid=docker('run','-d','--name',pilot,'--network','infra_network','--restart','unless-stopped',
          '--read-only','--init','--cap-drop','ALL','--security-opt','no-new-privileges',
          '--memory','256m','--cpus','0.5','--pids-limit','64','--log-opt','max-size=10m','--log-opt','max-file=3',*args,image)
        for _ in range(50):
            if healthy(cid): break
            time.sleep(1)
        else: raise SystemExit('MCP nuevo sin salud')
        print('Consulta privada:',flush=True)
        test('http://127.0.0.1:8792/mcp/ofertas')
        replace(old,new)
        changed=True
        reload()
        print('Consulta HTTPS:',flush=True)
        test(url)
        check(healthy('avioa-offers-mcp') and healthy('avioa-backend'),'Revisar servicios')
        docker('stop',previous)
    except BaseException:
        print('Fallo. Revirtiendo el piloto.',flush=True)
        if changed:
            replace(new,old)
            reload()
        if cid: docker('rm','-f',cid)
        docker('rename',previous,pilot)
        if not healthy(pilot): docker('start',pilot)
        raise
    print('PILOTO HTTPS OK',url,'| vence',until)
def verify(api):
    return docker('exec','-i','avioa-backend','node','-e',"""const fs=require('node:fs');
const hash=require('node:crypto').createHash('sha256').update(fs.readFileSync(0)).digest('hex');
if(hash!==process.env.OFFERS_CLAUDE_TOKEN_SHA256)process.exit(1);
console.log(process.env.OFFERS_CLAUDE_EXPIRES_AT)""",data=api)
if __name__=='__main__':
    try: main()
    except subprocess.CalledProcessError as err: sys.exit('Falló Docker en '+err.cmd[1]+'. Código '+str(err.returncode))
