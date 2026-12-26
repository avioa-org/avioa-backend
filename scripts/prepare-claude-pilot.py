"""Preparar el MCP privado y registrar la configuración de la próxima versión."""
import hashlib, os, re, stat, subprocess, tempfile, sys, time
from datetime import datetime, timedelta, timezone
from pathlib import Path

root = Path('/etc/avioa-claude-piloto')
env = Path('/opt/infra/projects/avioa-backend/.env.production')
image = 'sha256:76dde4990fd7ac84df37fb399a61e5f4e1b1b91d6f772d80089708953cbbe8a5'
name = 'avioa-offers-mcp-claude'
def require(ok, message):
    if not ok:
        raise SystemExit(message)
def docker(*args, data=None):
    return subprocess.check_output(['docker',*args],input=data,timeout=60).decode().strip()
def token(file):
    p=root/file
    st=p.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid==0 and not st.st_mode & 0o077, 'Permisos inesperados en '+file)
    value=p.read_bytes().strip()
    require(re.fullmatch(rb'[A-Za-z0-9_-]{43,128}',value), 'Formato incorrecto en '+file)
    return value
def save(path, data, gid=0, mode=0o600):
    with path.open('xb') as out:
        out.write(data)
        out.flush()
        os.fchown(out.fileno(),0,gid)
        os.fchmod(out.fileno(),mode)
        os.fsync(out.fileno())
def stage():
    require(os.geteuid()==0 and sys.argv[1:]==['--30-dias'], 'Ejecutar con sudo y --30-dias')
    os.umask(0o077)
    st=root.lstat()
    require(stat.S_ISDIR(st.st_mode) and st.st_uid==0 and not st.st_mode & 0o077, 'Carpeta privada inválida')
    api,client=token('api-token'),token('mcp-token')
    require(api!=client,'Los tokens deben ser distintos')
    info=env.lstat()
    require(stat.S_ISREG(info.st_mode) and stat.S_IMODE(info.st_mode)==0o600,'Revisar .env.production')
    original=env.read_bytes()
    require(b'OFFERS_CLAUDE_' not in original,'Ya hay configuración del piloto. No se sobrescribe.')
    require(docker('inspect','-f','{{.Image}}','avioa-offers-mcp')==image,'Cambió la imagen MCP')
    require(name not in docker('ps','-a','--format','{{.Names}}').splitlines(),'Ya existe el MCP piloto')
    docker('network','inspect','infra_network','-f','{{.Name}}')
    print('Montajes Nginx:')
    for line in docker('inspect','-f','{{range .Mounts}}{{println .Source "->" .Destination}}{{end}}','nginx').splitlines():
        if '/etc/nginx' in line: print(line)
    for line in docker('exec','nginx','nginx','-T').splitlines():
        if line.startswith('# configuration file '): source=line
        if re.match(r'\s*location\s+(?:=\s*)?/mcp/ofertas\s*\{',line): print(source, line.strip())
    digest=hashlib.sha256(api).hexdigest()
    require(digest.encode() not in original,'Credencial repetida')
    run=Path(tempfile.mkdtemp(prefix='instancia-',dir=root))
    save(run/'api',api+b'\n',1000,0o440)
    save(run/'hash',hashlib.sha256(client).hexdigest().encode()+b'\n',1000,0o440)
    save(run/'env.anterior',original)
    cid=docker('run','-d','--name',name,'--network','infra_network','--restart','unless-stopped',
        '--read-only','--init','--cap-drop','ALL','--security-opt','no-new-privileges',
        '--memory','256m','--cpus','0.5','--pids-limit','64','--log-opt','max-size=10m','--log-opt','max-file=3',
        '-v',str(run/'api')+':/run/secrets/offers-api-token:ro',
        '-v',str(run/'hash')+':/run/secrets/mcp-client-token.sha256:ro',image)
    try:
        for _ in range(50):
            if docker('inspect','-f','{{.State.Health.Status}}',cid)=='healthy': break
            time.sleep(1)
        else: raise SystemExit('El piloto no alcanzó healthy')
        check="""const fs=require('node:fs');
        (async()=>{
          const key=fs.readFileSync(0,'utf8').trim();
          const headers={Authorization:'Bearer '+key,'Content-Type':'application/json',Accept:'application/json, text/event-stream'};
          const r=await fetch('http://127.0.0.1:8792/mcp/ofertas',{method:'POST',headers,signal:AbortSignal.timeout(10000),
            body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/list',params:{}})});
          const tools=(await r.json()).result?.tools;
          if(!r.ok||tools?.length!==9||!tools.some(t=>t.name==='avioa_buscar_ofertas')) process.exit(1);
          console.log('MCP privado OK | 9 herramientas | credencial del piloto aceptada');
        })().catch(()=>process.exit(1));"""
        print(docker('exec','-i',cid,'node','-e',check,data=client))
        until=(datetime.now(timezone.utc)+timedelta(days=30)).strftime('%Y-%m-%dT%H:%M:%SZ')
        extra=f'\nOFFERS_CLAUDE_TOKEN_SHA256={digest}\nOFFERS_CLAUDE_EXPIRES_AT={until}\n'.encode()
        with tempfile.NamedTemporaryFile(dir=env.parent,delete=False) as out:
            temp=Path(out.name)
            out.write(original+extra)
            out.flush()
            os.fchown(out.fileno(),info.st_uid,info.st_gid)
            os.fsync(out.fileno())
        try:
            require(env.read_bytes()==original,'El entorno cambió durante la preparación')
            os.replace(temp,env)
        finally: temp.unlink(missing_ok=True)
    except BaseException:
        docker('rm','-f',cid)
        raise
    print('Respaldo privado:',run/'env.anterior')
    print('API preparada para el próximo despliegue. Vence UTC:',until)
    print('PILOTO PRIVADO OK')
if __name__=='__main__': stage()
