import { selectRows, captureTime, todayAt } from '../../src/modules/offers-manager/catalog/hunter-selection';
import { hunterWithinThreeDays } from '../../src/modules/offers-manager/catalog/hunter-pricing';
import { rate } from './fixtures';

const hour = 3600000;
const day = 24 * hour;
const iso = (t:number) => new Date(t).toISOString();
const date = (t:number) => iso(t).slice(0,10);
const references = ['2026-11-26T17:00:00Z','2027-03-15T17:00:00Z','2028-02-29T17:00:00Z'];
describe.each(references)('C-002/020/022/050 deterministic temporal boundaries %s', reference => {
 const epoch = Date.parse(reference);
 const row = (id=1, patch:any={}) => rate(id, {fecha_consulta:iso(epoch-hour),ida:date(epoch+45*day),regreso:date(epoch+48*day),cancelacion_gratis_hasta:date(epoch+10*day),...patch});
 it.each([[72*hour-1,true],[72*hour,false],[72*hour+1,false],[-1,false]])('strict window age=%d => %s',(age,eligible)=>{
  const r=row(1,{fecha_consulta:iso(epoch-Number(age))});
  expect(selectRows([r],{now:epoch}).all.length>0).toBe(eligible);
  expect(hunterWithinThreeDays(r,epoch)).toBe(eligible);
 });
 it('unknown timestamp is rejected without renewal',()=>{
  expect(selectRows([row(1,{fecha_consulta:'unknown'})],{now:epoch}).all).toEqual([]);
 });
 it('date-only and unzoned timestamps retain original Colombia midnight semantics',()=>{
  const d=date(epoch);
  expect(captureTime(d)).toBe(Date.parse(d+'T00:00:00-05:00'));
  expect(captureTime(d+' 18:45:00')).toBe(captureTime(d));
  expect(captureTime(d+'T18:45:00-05:00')).toBe(Date.parse(d+'T23:45:00Z'));
 });
 it.each([29,30,31])('free cancellation priority changes only beyond30days (%d)',days=>{
  const input=[row(1,{ida:date(epoch+days*day),regreso:date(epoch+(days+3)*day),precio_paquete_persona:1000000,cancelacion_gratuita:0}),row(2,{ida:date(epoch+days*day),regreso:date(epoch+(days+3)*day),precio_paquete_persona:1200000,cancelacion_gratuita:1})];
  const selected=selectRows(input,{now:epoch}).current.find((r:any)=>r._avioa_selection.recommended);
  expect(selected.id).toBe(days>30?2:1);
 });
 it('free cancellation ending yesterday cannot outrank lower price',()=>{
  const a=row(1,{precio_paquete_persona:1000000,cancelacion_gratuita:0}),b=row(2,{precio_paquete_persona:1200000,cancelacion_gratis_hasta:date(epoch-day)});
  expect(selectRows([a,b],{now:epoch}).current.find((r:any)=>r._avioa_selection.recommended).id).toBe(1);
 });
 it('Bogota date transition occurs at05UTC, not at UTC midnight',()=>{
  const d=date(epoch),midnight=Date.parse(d+'T05:00:00Z');
  expect(todayAt(midnight)).toBe(d);expect(todayAt(midnight-1)).toBe(date(midnight-day));
 });
 it('an open snapshot expires at72h without changing original capture data',()=>{
  const r=row(1,{fecha_consulta:iso(epoch-72*hour+1000)}),before=JSON.stringify(r);
  expect(selectRows([r],{now:epoch}).all).toHaveLength(1);
  expect(selectRows([r],{now:epoch+1000}).all).toHaveLength(0);
  expect(JSON.stringify(r)).toBe(before);
 });
});
