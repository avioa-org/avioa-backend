import { formatAdvisorMessage, formatAdvisorPreview } from '../../src/modules/offers-manager/domain/advisor-message';
import { readProductGallery } from '../../src/modules/offers-manager/gallery/product-gallery';
import { build, detail } from '../../src/modules/offers-query/domain/query-engine';
import { offer, workspace, now } from './fixtures';

describe('Promotion kinds do not inherit unrelated child conditions', () => {
  for (const kind of ['NOCHE_GRATIS', 'DESCUENTO', 'OTRO']) {
    for (const stale of [{ maxChildren: 0, maxAge: 0, childFlightFrom: 0 }, { maxChildren: 2, maxAge: 12, childFlightFrom: 250000 }]) {
      it(`${kind} ignores stale child values ${JSON.stringify(stale)} in preview and customer gallery`, () => {
        const o = multiple();
        o.variants.forEach((v: any) => { v.notes = ''; });
        o.promos = [{ id: 'general-promotion', kind, title: 'Cuarta noche gratis', variantIds: ['ene-hr'], minAdults: 2, notes: 'Aplica solo a las salidas seleccionadas.', ...stale }];
        const before = JSON.stringify(o);
        const message = copy(o);
        expect(message).toContain('Cuarta noche gratis');
        expect(message).toContain('Aplica solo a las salidas seleccionadas.');
        expect(message).toContain('Requiere mínimo 2 adultos');
        expect(message).not.toMatch(/Hasta \d+ niños|Hasta \d+ años|Vuelo de niño/);
        expect(formatAdvisorPreview(o, 'ene-hr', 'selectedVariant')).not.toMatch(/Hasta \d+ niños|Hasta \d+ años|Vuelo de niño/);
        expect(formatAdvisorPreview(o, 'oct-hr', 'selectedVariant')).not.toContain('Cuarta noche gratis');
        const snapshot: any = { revision: 1, payload: workspace([o]), updatedAt: '2026-12-11' };
        const id = 'p_' + Buffer.from(o.id).toString('base64url');
        const galleryMessage = readProductGallery(snapshot, id, {}, now).message;
        expect(galleryMessage).toContain('Cuarta noche gratis');
        expect(galleryMessage).not.toMatch(/Hasta \d+ niños|Hasta \d+ años|Vuelo de niño/);
        expect(JSON.stringify(o)).toBe(before);
      });
    }
  }
  it('keeps valid child benefits and their exact variant association', () => {
    const o = multiple();
    o.variants.forEach((v: any) => { v.notes = ''; });
    o.promos = [{ id: 'children', kind: 'ALOJAMIENTO_GRATIS', title: 'Niños gratis', variantIds: ['ene-hr'], maxChildren: 2, maxAge: 12, minAdults: 2, childFlightFrom: 250000, childFlightCurrency: 'COP', notes: 'Solo alojamiento.' }];
    const message = formatAdvisorPreview(o, 'ene-hr', 'selectedVariant');
    expect(message).toContain('Hasta 2 niños');
    expect(message).toContain('Hasta 12 años');
    expect(message).toContain('Vuelo de niño desde');
    expect(message).toContain('Solo alojamiento.');
    expect(formatAdvisorPreview(o, 'oct-hr', 'selectedVariant')).not.toContain('Niños gratis');
  });
  it('does not advertise zero children, zero age or zero minimum adults', () => {
    const o = multiple();
    o.variants.forEach((v: any) => { v.notes = ''; });
    o.promos = [{ id: 'incomplete', kind: 'ALOJAMIENTO_GRATIS', title: 'Beneficio por confirmar', variantIds: ['ene-hr'], maxChildren: 0, maxAge: 0, minAdults: 0, notes: '' }];
    expect(copy(o)).not.toMatch(/Hasta 0 niños|Hasta 0 años|mínimo 0 adultos/);
  });
});

const settings = { hotels: [], services: { transferGroups: [], domesticDestinations: [] } };
const model = (o: any) => build({ payload: workspace([o]), rows: [], config: settings, now });
const rows = (o: any) => model(o).groups[0].options;
const copy = (o: any) => formatAdvisorMessage(o, rows(o));
function multiple() {
  const o = offer('PUJ', { title: 'Punta Cana 5 días 4 noches desde Medellín', dest: 'PUJ', destName: 'Punta Cana', includes: ['Tiquetes aéreos ida y regreso desde Medellín', 'Alojamiento', 'Alimentación completa', 'Snacks', 'Bar abierto', 'Traslados'], excludes: ['Tours'] });
  o.periods = [
    { id: 'ene', nights: 4, start: '2027-01-22', end: '2027-01-26', extraDates: [{ start: '2027-01-28', end: '2027-02-01' }] },
    { id: 'oct', nights: 4, start: '2027-10-04', end: '2027-10-08' },
  ];
  o.variants = o.periods.flatMap((p: any) => [
    { ...o.variants[0], id: p.id + '-cat', periodId: p.id, name: 'Catalonia Punta Cana', hotel: 'Catalonia Punta Cana', price: p.id === 'ene' ? 4099000 : 2699000, room: '', meal: 'ALIMENTACION_COMPLETA_SNACKS_BAR' },
    { ...o.variants[0], id: p.id + '-hr', periodId: p.id, name: 'Hard Rock Punta Cana', hotel: 'Hard Rock Punta Cana', price: p.id === 'ene' ? 7599000 : 4699000, room: '', meal: 'ALIMENTACION_COMPLETA_SNACKS_BAR', notes: p.id === 'oct' ? '+ alojamiento gratis para 2 niños hasta los 17 años' : '' },
  ]);
  o.promos = [{ title: '+ alojamiento gratis para 2 niños hasta los 17 años', variantIds: ['oct-hr'], notes: 'Confirmar condiciones de la promoción antes de aprobar.', minAdults: 2 }];
  return o;
}
function europe() {
  const o = offer('EU', { title: 'EUROPA 17 días 15 noches visitando 4 países', dest: 'EUR', destName: 'Europa', kind: 'CIRCUITO', origin: 'BOG', includes: ['Vuelos desde Bogotá', 'Alojamiento en hoteles de categoría turista', 'Desayunos diarios'], excludes: ['Propinas', 'Traslado de salida'], sourceText: "Europa desde $1 por persona.\n🌍 Países: España – Italia – Francia - Suiza\nCiudades que visita:\nMadrid 🌆 París 🗼 Roma 🏟️\n\nEl plan incluye:\nVuelos\n📄 En este documento el día a día: https://bit.ly/4li20Bb" });
  o.periods = [
    { id: 'high', nights: 15, start: '2027-01-09', end: '2027-01-25' },
    { id: 'low', nights: 15, start: '2027-02-13', end: '2027-03-01' },
    { id: 'mid', nights: 15, start: '2027-02-06', end: '2027-02-22', extraDates: [{ start: '2027-03-06', end: '2027-03-22' }] },
  ];
  o.variants = o.periods.map((p: any) => ({ ...o.variants[0], id: p.id, periodId: p.id, hotel: 'hoteles de categoría turista', name: 'hoteles de categoría turista', room: '', price: { high: 13899000, low: 9199000, mid: 9499000 }[p.id] }));
  return o;
}
it('monthly hotels follow chronological months, use saved 5d/4n and prices, and put inclusions first', () => {
  const o = multiple(), before = JSON.stringify(o), m = copy(o);
  expect(m).toContain('Punta Cana 5 días ☀️ 4 noches 🌙');
  expect(m.indexOf('El plan incluye:')).toBeLessThan(m.indexOf('Enero 2027'));
  expect(m.indexOf('Enero 2027')).toBeLessThan(m.indexOf('Octubre 2027'));
  expect(m).toContain("Catalonia Punta Cana desde $4'099.000 COP por persona");
  expect(m).not.toContain("$3'399.000"); expect(m).not.toContain('4 días ☀️ 3 noches');
  expect(m.match(/🍽️/g)).toHaveLength(1); expect(JSON.stringify(o)).toBe(before);
});
it('free children promotion appears once, only with its hotel and applicable month', () => {
  const m = copy(multiple()), oct = m.indexOf('Octubre 2027');
  expect(m.match(/alojamiento gratis para 2 niños hasta los 17 años/g)).toHaveLength(1);
  expect(m.indexOf('alojamiento gratis')).toBeGreaterThan(oct);
  expect(m).toContain('Requiere mínimo 2 adultos'); expect(m).not.toContain('antes de aprobar');
});
it('different promotions/ages are never merged across dates or hotels', () => {
  const o = multiple(); o.variants[1].notes = '+ alojamiento gratis para 2 niños hasta los 12 años';
  o.promos.push({ title: o.variants[1].notes, variantIds: ['ene-hr'], notes: '' });
  const m = copy(o); expect(m).toContain('hasta los 12 años'); expect(m).toContain('hasta los 17 años');
  expect(m.indexOf('hasta los 12 años')).toBeLessThan(m.indexOf('Octubre 2027'));
});
it('a second rate in one month keeps exact date ranges instead of claiming a monthly price', () => {
  const o = multiple(); o.periods[1].start = '2027-01-26'; o.periods[1].end = '2027-01-30';
  const m = copy(o); expect(m).toContain('22-26'); expect(m).toContain('28-1 feb'); expect(m).toContain('26-30');
  expect(m).toContain("$2'699.000"); expect(m).toContain("$4'099.000");
});
it('matching hotel matrices share months; years and meals remain distinct', () => {
  const o = multiple();
  for (let i=2;i<4;i++) { o.variants[i].price=o.variants[i-2].price; o.variants[i].notes=''; }
  o.promos=[]; let m=copy(o); expect(m).toContain('Enero y Octubre 2027');
  o.periods[0].start='2026-12-22';o.periods[0].end='2026-12-26';o.periods[0].extraDates=[];
  m=copy(o);expect(m).toContain('Diciembre 2026');expect(m).toContain('Octubre 2027');expect(m).not.toContain('Diciembre y Octubre');
});
it('Europe rates are ascending numerically, keep cross-month dates and the actual lowest stored price', () => {
  const m = copy(europe()), tariffs = [...m.matchAll(/Tarifa \$([\d'.]+) COP/g)].map(x=>Number(x[1].replace(/[.'']/g,'')));
  expect(tariffs).toEqual([9199000,9499000,13899000]);
  expect(m).toContain("EUROPA 17 días ☀️ 15 noches 🌙 desde $9'199.000 COP por persona");
  expect(m).toContain('Febrero 2027 13-1 mar'); expect(m).toContain('Marzo 2027 6-22');
  expect(m).not.toContain('desde $1 por persona'); expect(m).not.toContain("$9'999.000");
});
it('countries, cities and itinerary link survive, and private fields never enter advisor copy', () => {
  const o = europe(); o.internalAssembly = 'PRIVATE_COSTS';o.internalPaymentPlan='PRIVATE_PAY';o.notes='PRIVATE_NOTES';
  const m = copy(o); expect(m).toContain('España – Italia – Francia - Suiza');expect(m).toContain('Madrid 🌆 París 🗼 Roma 🏟️');expect(m).toContain('https://bit.ly/4li20Bb');expect(m).not.toMatch(/PRIVATE_/);
});
it('Turkey also sorts by price, including a generic destination code', () => {
  const o = europe();o.title='Turquía desde Bogotá';o.dest='IST';o.destName='Turquía';
  const m=copy(o);expect(m.indexOf("Tarifa $9'199.000")).toBeLessThan(m.indexOf("Tarifa $13'899.000"));
});
it('currencies, units and occupancies are not converted or compared as one minimum', () => {
  const o=europe();o.variants[0].currency='USD';o.variants[0].price=1299.5;o.variants[0].basis='POR_PAREJA';o.variants[0].occupancy='TRIPLE';
  const m=copy(o);expect(m).toContain('1.299,5 USD por pareja');expect(m).toContain('Acomodación para 3 personas');
  expect(m.split('\n')[0]).not.toContain('desde');expect(m).toContain('moneda, unidad y ocupación');
});
it('single-date Aruba shows the exact year, hotel, charge, exclusions and conditions', () => {
  const o=offer('AUA',{title:'Aruba 4 días todo incluido',includes:['Vuelos desde Medellín','Alojamiento','Traslados'],excludes:['Tours'],conditions:[{type:'AEREO',text:'Solo incluye un bolso pequeño.'}],charges:[{name:'Tarifa de sostenibilidad',amount:20,currency:'USD',unit:'POR_PERSONA',included:false}],internalAssembly:'NO_PUBLICAR'});
  o.periods[0].start='2027-09-05';o.periods[0].end='2027-09-08';o.variants[0].hotel='Divi Dutch Village';o.variants[0].name='Divi Dutch Village';o.variants[0].price=3599000;
  const m=copy(o);expect(m).toContain('Fecha de viaje: Del 5 al 8 de septiembre 2027');expect(m).toContain("$3'599.000 COP por persona");expect(m).toContain('Divi Dutch Village');expect(m).toContain('20 USD por persona');expect(m).toContain('Solo incluye un bolso pequeño.');expect(m).not.toContain('NO_PUBLICAR');
});
it('single cross-year trip does not lose the departure year', () => {
  const o=offer();o.periods[0].start='2026-12-30';o.periods[0].end='2027-01-02';
  expect(copy(o)).toContain('Del 30 de diciembre de 2026 al 2 de enero 2027');
});
it('one selected option never borrows another hotel, price, date, room or promotion', () => {
  const o=multiple(), all=rows(o), selected=all.find((r:any)=>r.hotel.nombre==='Catalonia Punta Cana'&&r.fecha_salida==='2027-01-22');
  const m=formatAdvisorMessage(o,[selected]); expect(m).toContain('Catalonia');expect(m).not.toMatch(/Hard Rock|gratis|Octubre|4\'699/);
});
it('Rio con/sin tours remain different modes, with their exact details and prices', () => {
  const o=offer('RIO',{title:'Río de Janeiro desde Medellín',dest:'RIO',destName:'Río de Janeiro'});
  o.variants=[{...o.variants[0],id:'sin',hotel:'Savoy Othon Lite',name:'Sin tours',price:2999000,notes:'No incluye tours.'},{...o.variants[0],id:'con',hotel:'Savoy Othon Lite',name:'Con tours',price:3599000,notes:'Incluye Full Day: Catedral y Maracaná.'}];
  const m=copy(o);expect(m).toContain('Sin tours');expect(m).toContain('Con tours');expect(m).toContain('Incluye Full Day: Catedral y Maracaná.');
  const selected=formatAdvisorPreview(o,'sin','selectedVariant');expect(selected).not.toMatch(/Con tours|Full Day|3'599/);
});
it('numeric COP formatting preserves sub-million amounts and does not round decimals', () => {
  const o=offer();o.variants[0].price=899000.5;expect(copy(o)).toContain('$899.000,5 COP');
});
it('gallery formats all eligible options even on later pages and excludes expired/sold options', () => {
  const o=multiple();o.variants.push({...o.variants[0],id:'sold',hotel:'SOLD_OUT',availability:'AGOTADA'});
  o.periods.push({id:'past',nights:4,start:'2025-01-01',end:'2025-01-05'});o.variants.push({...o.variants[0],id:'old',periodId:'past',hotel:'PAST_HOTEL'});
  const snapshot:any={revision:1,payload:workspace([o]),updatedAt:'2026-12-05'};const id='p_'+Buffer.from(o.id).toString('base64url');
  const m=readProductGallery(snapshot,id,{},now).message;expect(m).not.toMatch(/SOLD_OUT|PAST_HOTEL/);
  expect(m).toBe(readProductGallery(snapshot,id,{page:'99'},now).message);
});
it('public API message stays exactly identical before and after rendering advisor copy', () => {
  const o=europe(), m=model(o), id=m.groups[0].id, before=JSON.stringify(m), apiBefore=detail(m,id,{},'mensaje').mensaje_whatsapp;
  formatAdvisorMessage(o,m.groups[0].options);expect(JSON.stringify(m)).toBe(before);expect(detail(m,id,{},'mensaje').mensaje_whatsapp).toBe(apiBefore);
  expect(apiBefore).toContain('Fechas disponibles:');expect(apiBefore).not.toContain('Tarifa $');
});
it('an absent year is not inferred and a flexible trip remains explicit', () => {
  const o=europe();o.periods=[{id:'unknown',nights:15,flexible:true,partialStart:'13/02',partialEnd:'01/03'}];o.variants=[{...o.variants[0],periodId:'unknown'}];
  const m=copy(o);expect(m).toContain('año por confirmar');expect(m).not.toContain('2027');
});
it('explicit original-text mode remains available in editor preview', () => {
  const o=offer('RAW',{messageMode:'ORIGINAL_EXCEL',commercialMessage:'Original elegido por Producto'});expect(formatAdvisorPreview(o)).toContain('Original elegido por Producto');
});

it('advertised travel days include flights and do not change the stored hotel nights', () => {
  const o=europe();o.title='Turquía desde Bogotá';o.sourceText='Turquía 11 días ☀️ 9 noches 🌙 desde $1';
  for(const p of o.periods) p.nights=9;
  expect(copy(o).split('\n')[0]).toContain('11 días ☀️ 9 noches');
});

it('structured promotion ages and adult requirements stay tied to exact variant IDs', () => {
  const o=multiple();
  o.variants[1].notes='';o.variants[3].notes='';
  o.promos=[{title:'Niños gratis',variantIds:['ene-hr'],maxAge:12,maxChildren:2,minAdults:2,notes:''},{title:'Niños gratis',variantIds:['oct-hr'],maxAge:17,maxChildren:2,minAdults:3,notes:''}];
  const m=copy(o), first=m.slice(0,m.indexOf('Octubre 2027')), last=m.slice(m.indexOf('Octubre 2027'));
  expect(first).toContain('Hasta 12 años');expect(first).not.toContain('Hasta 17 años');
  expect(last).toContain('Hasta 17 años');expect(last).toContain('Requiere mínimo 3 adultos');expect(last).not.toContain('Hasta 12 años');
});
