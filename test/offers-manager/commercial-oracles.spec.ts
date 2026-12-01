import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as core from '../../src/modules/offers-query/domain/query-engine';
const fixture=JSON.parse(readFileSync(join(__dirname,'fixtures/original-commercial-oracles.json'),'utf8'));
describe('Exact recovered commercial engine parity on original fixtures',()=>{
 const model=core.build(fixture.input);
 it.each(fixture.cases.map((c:any,i:number)=>({...c,testId:i})))('original contract oracle $testId ($kind/$section)',(c:any)=>{
  const actual=c.kind==='query'?core.query(model,c.query):c.kind==='detail'?core.detail(model,c.id,c.query,c.section):core.context(model,c.query,c.section);
  expect(actual).toEqual(c.expected);
 });
});
