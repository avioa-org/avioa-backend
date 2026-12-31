"""Generate one UI module for the private browser and the React portal."""
from pathlib import Path
import json
here=Path(__file__).resolve().parent
def module():
    raw=(here.parent/'v653/vista.html').read_text()
    style=raw.split('<style>')[1].split('</style>')[0].replace('body{',':host{display:block;',1)
    style+=".card .body{padding:18px;gap:10px}.report661{width:100%;padding:12px}.report661 label{display:block}.report661 textarea,.report661 select{display:block;width:100%;margin:6px 0 12px}.report661 button{margin:5px}.report661[hidden]{display:none}"
    layout=raw[raw.index('<main>'):raw.index('</main>')+7]
    js=raw[raw.index('const $='):raw.rindex('draw();')]
    js=js.replace('document.querySelector(s)','rootEl.querySelector(s)').replace(', q=new Queue()','')
    js=js.replace("filter('day','Fecha de consulta',Object.keys(data.days).sort().reverse());",'')
    js=js.replace('data.days[controls.day.value].filter(x=>q.pending.get(key(x))!==\'report\'&&','rows.filter(x=>')
    js=js.replace("document.addEventListener('keydown'", "rootEl.querySelector('main').addEventListener('keydown'")
    js=js.replace('if(!items.length)add(root,\'h2\',\'Sin coincidencias. Prueba con otros filtros.\');',
        "if(!items.length)add(root,'h2',rows.length?'Sin resultados para estos filtros':'Sin ofertas verificadas vigentes');")
    js=js.replace("add(plan,'p','Captura del '+date(y.day)+' · Consulta el precio y la disponibilidad antes de cotizar.','hint');",
      "add(plan,'p','Verificada '+stamp(y.checked)+' · Sujeta a disponibilidad al reservar.','hint');")
    js=js[:js.index(' const verify=')]+"""
 const act=async(kind,reason='',note='')=>{
    for(const b of actions.querySelectorAll('button'))b.disabled=true;
    await submit(y,kind,reason,note);
 };
 const verify=btn(actions,y.pending?'Verificación en cola':'Verificar ahora',()=>act('verify'),'primary');
 verify.disabled=y.pending;
 const show=btn(actions,'Reportar inconsistencias',()=>{form.hidden=!form.hidden;if(!form.hidden)reason.focus()});
 const form=add(actions,'div','','report661');form.hidden=true;
 const reason=add(add(form,'label','Motivo'),'select');
 for(const text of ['Disponibilidad','Precio','Habitación','Alimentación','Traslados','Cancelación','Enlace','Otro'])add(reason,'option',text);
 const note=add(add(form,'label','Observación opcional'),'textarea');note.maxLength=300;
 add(form,'small','La tarifa se ocultará. Traslados, cancelación, enlaces y otros motivos requieren revisión humana.');
 btn(form,'Enviar reporte',()=>act('report',reason.value,note.value),'primary');
 btn(form,'Cancelar',()=>{form.hidden=true;show.focus()});
 add(actions,'small',range(y)+' · '+money(y.price)+' · Verificada '+stamp(y.checked));
 """+js[js.index(' for(const v of group){'):]
    js=js.replace('function choose(y){','function choose(y){activeId=y.id;').replace("function closeDetail(){","function closeDetail(){activeId=null;")
    js=js.replace('onclick=()=>{for(const [k,e]', 'onclick=()=>{filters={};for(const [k,e]').replace('x.news?1:', 'x.news&&x.day===new Date().toLocaleDateString("sv-SE",{timeZone:"America/Bogota"})?1:').replace('const root=$(\'#groups\');','if(activeId){const found=[...groups.values()].find(g=>g.some(x=>x.id===activeId));if(found)detail(found,found.find(x=>x.id===activeId),false);else activeId=null;} const root=$(\'#groups\');')
    js=js.replace("tags(card,v);","tags(card,v);if(v.lowHistory)add(card,'small','Referencia histórica limitada.','note');")
    js=js.replace("groups.size+' opciones de hotel y salida · '+items.length+' tarifas'","groups.size+(groups.size===1?' opción':' opciones')+' · '+items.length+(items.length===1?' tarifa':' tarifas')").replace("tags(body,x);","tags(body,x);add(body,'small','Verificada '+stamp(x.checked));")
    js=js.replace("tags(card,v);","tags(card,v);if(v.category==='Mejor precio del destino')add(card,'small','Entre los tres mejores del corte del '+date(v.day),'hint');")
    assert 'q.pending' not in js and 'Solicitud simulada' not in js
    return """export function mount(host,api){
const rootEl=host.shadowRoot||host.attachShadow({mode:'open'});
const template="""+json.dumps('<style>'+style+'</style>'+layout,ensure_ascii=False)+""";
let dead=false,serial=0,previous='',activeId=null,filters={},expires=0,requesting=false;
const stamp=t=>new Date(t*1000).toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'short',timeStyle:'short'});
function clear(message){rootEl.textContent=message;previous='';}
function paint(data){
rootEl.innerHTML=template;
"""+js+"""
for(const [k,v] of Object.entries(filters))if(controls[k]&&(controls[k].tagName!=='SELECT'||[...controls[k].options].some(o=>o.value===v)))controls[k].value=v;
rootEl.oninput=()=>{filters=Object.fromEntries(Object.entries(controls).map(([k,v])=>[k,v.value]))};
draw();
}
async function refresh(){
 if(dead||requesting)return;
 const id=++serial;
 try{
 const result=await api('feed');
 if(dead||serial!==id)return;
 if(result.protocol!==66||!Array.isArray(result.items))throw Error();
 const items=result.items.filter(x=>x.expiry*1000>Date.now());
 expires=Math.min(...items.map(x=>x.expiry*1000));
 const hash=JSON.stringify(items);
 if(hash!==previous){
 previous=hash;
 paint({days:{live:items},hotels:result.hotels});
 }
 }catch{if(!dead&&serial===id)clear('No se pudo comprobar la vigencia. Reintentando…')}
}
async function submit(y,action,reason,note){
 if(requesting||dead)return;
 requesting=true;serial++;
 clear(action==='report'?'Ocultando tarifa y solicitando revisión…':'Solicitando verificación…');
 try{await api('request',{id:y.id,version:y.version,action,reason,note});}
 catch{if(!dead)clear('No se confirmó la solicitud. Revisa el estado al actualizar.');return}
 finally{requesting=false}
 await refresh();
}
clear('Consultando ofertas verificadas…');refresh();
const timer=setInterval(refresh,15000);
const expiry=setInterval(()=>{if(expires && expires<=Date.now()){expires=0;clear('Actualizando vigencia…');refresh()}},1000);
return ()=>{dead=true;serial++;clearInterval(timer);clearInterval(expiry);rootEl.oninput=null;rootEl.replaceChildren()};
}"""
if __name__=='__main__':print(module())
