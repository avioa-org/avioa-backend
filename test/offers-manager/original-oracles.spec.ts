import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { formatOfferMessage } from '../../src/modules/offers-manager/domain/offer-message';
const fixture=JSON.parse(readFileSync(join(__dirname,'fixtures/original-offer-messages.json'),'utf8'));
describe('Exact recovered source message oracles (not hand-written approximations)',()=>{
 it.each(fixture.cases)('O-043/046/047 $id matches original UTF-8 message', (test:any)=>{expect(formatOfferMessage(test.input,test.variantId??null)).toBe(test.expected);});
});
