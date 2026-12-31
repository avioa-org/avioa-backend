"""Loopback only. The randomly generated pilot key never enters an HTTP URL."""
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import json,os,secrets,sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
import pilot as p
import ui

HTML="""<!doctype html><html lang="es"><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>aVioa · Piloto privado</title>
<body style="margin:0;font:16px system-ui"><p style="padding:0 4%">aVioa · Piloto privado de revalidación</p>
<div id="app"></div><script type="module" src="/boot.js"></script></body></html>"""
BOOT="""import {mount} from '/view.js';
const key=location.hash.slice(1);
history.replaceState(null,'','/');
if(!key)document.getElementById('app').textContent='Abre el enlace privado completo desde la terminal.';
else mount(document.getElementById('app'),async(path,body)=>{
const r=await fetch('/'+path,{method:body?'POST':'GET',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(8000)});
if(!r.ok)throw Error();return r.json();
});"""
class Handler(BaseHTTPRequestHandler):
    def log_message(self,*a):pass
    def send(self,status,obj,typ='application/json'):
        data=(json.dumps(obj) if typ=='application/json' else obj).encode()
        self.send_response(status)
        self.send_header('Content-Type',typ+'; charset=utf-8')
        self.send_header('Cache-Control','no-store')
        self.send_header('Referrer-Policy','no-referrer')
        self.send_header('Content-Security-Policy',"default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'unsafe-inline'; img-src https://cdn.travelconline.com; frame-ancestors 'none'")
        self.send_header('Content-Length',str(len(data)))
        self.end_headers()
        self.wfile.write(data)
    def auth(self):
        return secrets.compare_digest(self.headers.get('Authorization','').encode(),('Bearer '+self.server.key).encode())
    def do_GET(self):
        if self.path=='/':return self.send(200,HTML,'text/html')
        if self.path=='/boot.js':return self.send(200,BOOT,'text/javascript')
        if self.path=='/view.js':return self.send(200,ui.module(),'text/javascript')
        if self.path!='/feed' or not self.auth():return self.send(403,{})
        self.send(200,p.feed())
    def do_POST(self):
        if self.path!='/request' or not self.auth():return self.send(403,{})
        try:
            n=int(self.headers.get('Content-Length','0'))
            if not 0<n<=4096:raise ValueError()
            b=json.loads(self.rfile.read(n))
            if not isinstance(b,dict) or any(type(b[k])!=int or not 0<=b[k]<2**53 for k in ('id','version')):raise ValueError()
            ok=p.action(b['id'],b['action'],self.headers.get('X-Avioa-Actor','piloto')[:96],b['version'],b.get('reason',''),b.get('note',''))
        except (ValueError,TypeError,KeyError):return self.send(400,{})
        self.send(200 if ok else 409,{'ok':ok})

if __name__=='__main__':
    os.umask(0o077)
    p.init()
    server=ThreadingHTTPServer(('127.0.0.1',18667),Handler)
    file=p.BASE/'key'
    if not file.exists():file.write_text(secrets.token_urlsafe(32))
    server.key=file.read_text().strip()
    if len(server.key)<40:sys.exit('Clave local inválida')
    print('Portal privado en 127.0.0.1:18667',flush=True)
    server.timeout=2
    import time
    end=time.monotonic()+7200
    while time.monotonic()<end and not (p.BASE/"pause").exists():server.handle_request()
    server.server_close()
