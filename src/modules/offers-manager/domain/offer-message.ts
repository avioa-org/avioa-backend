// Port of recovered pure source. Types added at the JSON boundary; no DOM/runtime execution.
// Original EXT-00022 money
const money: any = (v: any, c: any = 'COP') =>
  c === 'POR_CONFIRMAR'
    ? v == null
      ? 'Por definir'
      : new Intl.NumberFormat('es-CO').format(Number(v)) +
        ' · moneda por confirmar'
    : v === null || v === undefined || v === ''
      ? 'Por definir'
      : new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(
          Number(v),
        ) +
        ' ' +
        c;
// Original EXT-00023 datePretty
const datePretty: any = (v: any) => {
  if (!v) return '';
  let d: any = new Date(v + 'T12:00:00') as any;
  return Number.isNaN(d.valueOf())
    ? v
    : d.toLocaleDateString('es-CO', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
      });
};
// Original EXT-00094 sourceDatesMessage
function sourceDatesMessage(p: any): any {
  const dates: any = [p, ...(p?.extraDates || [])];
  const source: any = dates
    .filter((d: any) => d.partialStart && d.partialEnd)
    .map((d: any) => ({ departure: d.partialStart, return: d.partialEnd }));
  if (!source.length) source.push(...(p?.sourceDates || []));
  if (!source.length) return '';
  const months: any = [
    '',
    'Enero',
    'Febrero',
    'Marzo',
    'Abril',
    'Mayo',
    'Junio',
    'Julio',
    'Agosto',
    'Septiembre',
    'Octubre',
    'Noviembre',
    'Diciembre',
  ];
  const groups: any = new Map();
  let missingYear: any = false,
    needsReview: any = false;
  for (const d of source) {
    if (d.resolvedKey) continue;
    const a: any = String(d.departure || '')
        .split('/')
        .map(Number),
      b: any = String(d.return || '')
        .split('/')
        .map(Number);
    if (!a[0] || !a[1] || !b[0] || !b[1]) continue;
    const sameMonth: any = a[1] === b[1],
      year: any = d.year || '',
      ey: any = d.endYear || year,
      key: any = months[a[1]] + (year ? ' ' + year : '');
    const range: any =
      sameMonth && (!year || year === ey)
        ? `${a[0]}-${b[0]}`
        : `${a[0]} al ${b[0]} de ${months[b[1]].toLowerCase()}${ey && ey !== year ? ' ' + ey : ''}`;
    if (!groups.has(key)) groups.set(key, []);
    if (!groups.get(key).includes(range)) groups.get(key).push(range);
    if (!year) missingYear = true;
    if (d.needsLinkReview) needsReview = true;
  }
  if (!groups.size) return '';
  return [
    '🗓️ *Fechas disponibles:*',
    ...[...groups].map(
      ([month, ranges]: any) => month + ' ' + ranges.join(' • '),
    ),
  ].join('\n');
}
// Original EXT-00096 offerRows
function offerRows(o: any, selectedRows: any = null): any {
  if (Array.isArray(selectedRows))
    return selectedRows.filter((x: any) => x.o?.id === o.id && x.p && x.v);
  return (o.periods || []).flatMap((p: any) =>
    (o.variants || [])
      .filter((v: any) => v.periodId === p.id)
      .map((v: any) => ({ o, p, v })),
  );
}
// Original EXT-00097 whatsappOfferText
let whatsappOfferText: any = function (o: any, selectedRows: any = null): any {
  if (o.messageMode === 'ORIGINAL_EXCEL' && !selectedRows)
    return (
      (o.commercialMessage || o.sourceText || 'Sin texto comercial') +
      '\n\n🧪 ' +
      (o.status === 'PUBLICADA_DEMO'
        ? 'VISTA INTERNA: oferta aprobada para este entorno privado.'
        : 'VISTA INTERNA: borrador sujeto a revisión y aprobación comercial.')
    );
  const rows: any = offerRows(o, selectedRows);
  if (!rows.length)
    return 'No hay planes y tarifas que correspondan a estos filtros.';
  const origin: any =
    { MDE: 'Medellín', BOG: 'Bogotá' }[o.origin] ||
    o.origin ||
    'Origen por definir';
  const lines: any = [
    `🌴 *${o.title}*`,
    `✈️ Desde ${origin} hacia ${o.destName || o.dest}`,
  ];
  if (o.description) lines.push('', o.description);
  const usedPeriods: any = new Set(rows.map((x: any) => x.p.id));
  let anyFlexible: any = false;
  for (const p of (o.periods || []).filter((p: any) => usedPeriods.has(p.id))) {
    const variants: any = rows
      .filter((x: any) => x.p.id === p.id)
      .map((x: any) => x.v);
    if (!variants.length) continue;
    lines.push(
      '',
      `🌞 *${p.label || p.nights + ' noches'}*${p.recommended && !String(p.label).toLowerCase().includes('recomend') ? ' ⭐ Recomendado' : ''}`,
    );
    const dates: any = v14PeriodDates(p);
    if (dates.length) {
      for (const d of dates)
        lines.push(`🗓 ${datePretty(d.start)} al ${datePretty(d.end)}`);
    }
    if (sourceDatesMessage(p)) lines.push(sourceDatesMessage(p));
    else if (!v14PeriodDates(p).length) anyFlexible = true;
    for (const v of variants) {
      const label: any =
        v.hotel && v.name && v.name !== v.hotel
          ? v.name
          : v.hotel || v.name || 'Opción por definir';
      let price: any =
        Number(v.price) > 0
          ? `desde ${money(v.price, v.currency || 'COP')}`
          : 'precio por cotizar';
      let priceBase: any =
        v.basis === 'POR_PAREJA'
          ? ' por pareja'
          : v.basis === 'POR_PAQUETE'
            ? ' por paquete'
            : '';
      const promo: any = (o.promos || [])
        .filter((pr: any) => (pr.variantIds || []).includes(v.id))
        .map((pr: any) => pr.title)
        .join('; ');
      lines.push(
        `🏨 ${label} — ${price}${priceBase}${promo ? ' 🎁 ' + promo : ''}`,
      );
      if (
        v.notes &&
        !/^Tarifa textual del Excel\.|^Tarifa y condiciones textuales del Excel;/.test(
          v.notes,
        )
      )
        lines.push(`   ↳ ${v.notes}`);
      if (
        v.meal &&
        !['SEGUN_PLAN', 'POR_CONFIRMAR', 'NO_INDICADO'].includes(v.meal)
      )
        lines.push(`   🍽️ ${mealName(v.meal)}`);
    }
  }
  if (anyFlexible)
    lines.push(
      '',
      '🗓 Fechas exactas de salida por confirmar según disponibilidad.',
    );
  else if (rows.some((x: any) => v14PeriodDates(x.p).length > 1))
    lines.push(
      '',
      '📌 Las tarifas del bloque se presentan para las fechas anteriores; comprobar aplicación del precio para cada salida antes de reservar.',
    );
  const base: any = new Set(
    rows.map(
      (x: any) => (x.v.basis || 'POR_PERSONA') + '|' + (x.v.occupancy || ''),
    ),
  );
  if (base.size === 1) {
    const x: any = rows[0].v;
    lines.push(
      '',
      '💰 ' +
        (x.basis === 'POR_PAREJA'
          ? 'Valores por pareja'
          : x.basis === 'POR_PAQUETE'
            ? 'Valores por paquete'
            : 'Valores por persona') +
        (x.occupancy === 'DOBLE' ? ', en acomodación doble' : '') +
        '.',
    );
  } else
    lines.push(
      '',
      '💰 Revisa la unidad de cada precio: las variantes pueden tener bases de cobro diferentes.',
    );
  if ((o.includes || []).length)
    lines.push(
      '',
      '✅ *El plan incluye:*',
      ...(o.includes || []).map((x: any) => '• ' + x),
    );
  if ((o.excludes || []).length)
    lines.push(
      '',
      '🚫 *No incluye:*',
      ...(o.excludes || []).map((x: any) => '• ' + x),
    );
  const promos: any = (o.promos || []).filter((pr: any) =>
    (pr.variantIds || []).some((id: any) =>
      rows.some((x: any) => x.v.id === id),
    ),
  );
  if (promos.length)
    lines.push(
      '',
      '🎁 *Promociones:*',
      ...promos.map(
        (pr: any) =>
          `• ${pr.title}${pr.minAdults === null ? ' (condición de adultos pendiente de confirmar)' : ''}${pr.notes ? ' — ' + pr.notes : ''}`,
      ),
    );
  const charges: any = (o.charges || []).filter((c: any) => !c.included);
  if (charges.length)
    lines.push(
      '',
      '⚠️ *Cargos adicionales no incluidos:*',
      ...charges.map(
        (c: any) =>
          `• ${c.name}: ${c.amount === null ? 'valor pendiente de confirmar' : money(c.amount, c.currency || 'COP')}${c.unit === 'POR_NOCHE' ? ' por noche' : c.unit === 'PERSONA_NOCHE' ? ' por persona/noche' : ''}${c.note ? ' — ' + c.note : ''}`,
      ),
    );
  if (hunterCommercialConditions(o).length)
    lines.push(
      '',
      '📋 *Condiciones importantes:*',
      ...hunterCommercialConditions(o).map((c: any) => '• ' + c.text),
    );
  if (
    o.commercialMessage &&
    (!o.importedCommercialMessage ||
      o.commercialMessage !== o.importedCommercialMessage)
  )
    lines.push('', o.commercialMessage);
  lines.push(
    '',
    `📌 ${o.publicNote || 'Precios sujetos a disponibilidad y recotización.'}`,
  );
  if (!o.availabilityConfirmed) lines.push('⚠️ Disponibilidad no confirmada.');
  if (!o.priceConfirmed)
    lines.push('⚠️ Precios de referencia pendientes de reconfirmar.');
  lines.push(
    '',
    '🧪 SIMULACIÓN INTERNA: no enviar a clientes sin aprobación comercial.',
  );
  return lines.join('\n');
};
// Original EXT-00098 mealName
function mealName(m: any): any {
  return (
    {
      SEGUN_PLAN: 'Alimentación según plan',
      ALIMENTACION_COMPLETA: 'Alimentación completa',
      ALIMENTACION_COMPLETA_SNACKS_BAR:
        'Alimentación completa, snacks y bar abierto',
      TODO_INCLUIDO: 'Todo incluido',
      DESAYUNO: 'Desayuno',
      MEDIA_PENSION: 'Media pensión',
      SOLO_HABITACION: 'Solo alojamiento',
      NO_INDICADO: 'Alimentación no indicada',
      POR_CONFIRMAR: 'Alimentación por confirmar',
    }[m] || m
  );
}
// Original EXT-00128 offerAvailable
function offerAvailable(o: any): any {
  o.status = 'PUBLICADA_DEMO';
  o.priceConfirmed = true;
  o.availabilityConfirmed = true;
  return o;
}
// Original EXT-00150 v14PeriodDates
// AVIOA V14: múltiples fechas de salida por bloque, sin duplicar hoteles o precios.
function v14PeriodDates(p: any): any {
  if (!p || p.flexible) return [];
  const all: any = [
    { start: p.start || '', end: p.end || '' },
    ...(Array.isArray(p.extraDates) ? p.extraDates : []),
  ];
  const seen: any = new Set();
  return all.filter((d: any) => {
    if (!d.start || !d.end) return false;
    const key: any = d.start + '|' + d.end;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
// Original EXT-00208 hunterCommercialConditions
function hunterCommercialConditions(o: any): any {
  const conditions: any = o.conditions || [];
  return /CAZADOR/.test(o.source || '') || /^CAZ-/.test(o.id || '')
    ? conditions.filter(
        (c: any) => !['CANCELACION', 'PENALIDAD'].includes(c.type),
      )
    : conditions;
}
// Original EXT-00250 productCleanMessage
let productCleanMessage: any = function (text: any): any {
  return String(text)
    .split('\n')
    .filter(
      (line: any) =>
        !/Año no indicado en el Excel|Reconfirmar la correspondencia de estas fechas|Las fechas sin año siguen pendientes de confirmación|Disponibilidad no confirmada|Precios de referencia pendientes de reconfirmar|SIMULACIÓN INTERNA: no enviar|Oferta pendiente de aprobación comercial|BORRADOR · VISTA PREVIA|EN REVISIÓN · VISTA PREVIA|OFERTA DE PRODUCTO · PUBLICADA EN ESTA DEMO|Tarifa sujeta a reconfirmación antes de reservar|Precios sujetos a cambios por disponibilidad. Confirmar antes de reservar/.test(
          line,
        ),
    )
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
const availableOfferText: any = whatsappOfferText;
// Original EXT-00253 whatsappOfferText
whatsappOfferText = function (o: any, ...args: any[]) {
  return productCleanMessage(
    availableOfferText(offerAvailable({ ...o }), ...args),
  );
};
// Original EXT-00262 avioaPreviousCleanMessage
// BEGIN AVIOA COMMERCIAL MESSAGE CLEANUP V1
const avioaPreviousCleanMessage: any = productCleanMessage;
// Original EXT-00263 productCleanMessage
productCleanMessage = function (text: any) {
  const base: any = avioaPreviousCleanMessage(text).replace(
    /\s*\(Respuesta principal para este destino\)/gi,
    '',
  );
  const redundantCouple: any =
    /Valor(?:es)? por (?:2 personas|pareja)[^\n]*acomodaci[oó]n doble/i.test(
      base
        .split('\n')
        .filter((line: any) => !/^\s*💰/.test(line))
        .join('\n'),
    );
  const lines: any = [];
  let skipReferences: any = false,
    otherOffers: any = false;
  for (let line of base.split('\n')) {
    if (/^\s*🎁\s*\*?Otras referencias de Producto:/i.test(line)) {
      skipReferences = true;
      continue;
    }
    if (skipReferences) {
      if (!line.trim() || /^\s*[•*-]\s+/.test(line)) continue;
      skipReferences = false;
    }
    if (
      /^\s*Los beneficios del gestor no se aplican automáticamente a las tarifas relámpago\./.test(
        line,
      )
    )
      continue;
    if (
      redundantCouple &&
      /^\s*💰\s*Valores por pareja, en acomodación doble\.\s*$/.test(line)
    )
      continue;
    if (
      /^\s*(?:🎁|⚡)\s*\*?(Otras ofertas del gestor|Ofertas relámpago independientes|Otras ofertas):/i.test(
        line,
      )
    ) {
      if (otherOffers) continue;
      otherOffers = true;
      line = '🎁 *Otras ofertas:*';
    }
    lines.push(line);
  }
  return lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
};
// Original EXT-00095/EXT-00252/EXT-00254: effective variant preview, distinct from the complete offer.
let whatsappText: any = function (o: any, p: any, v: any) {
  if (!p || !v)
    return 'Agrega una duración y una tarifa para generar la vista previa.';
  const promos = (o.promos || []).filter((x) => x.variantIds.includes(v.id));
  const applicableCharges = (o.charges || []).filter((x) => !x.included);
  const inc = o.includes.map((x) => '✅ ' + x).join('\n');
  const ex = o.excludes.map((x) => '• ' + x).join('\n');
  const time = v14PeriodDates(p).length
    ? v14PeriodDates(p)
        .map((d) => `🗓 ${datePretty(d.start)} al ${datePretty(d.end)}`)
        .join('\n') +
      (sourceDatesMessage(p) ? '\n' + sourceDatesMessage(p) : '')
    : sourceDatesMessage(p) || 'Fechas por confirmar según disponibilidad.';
  const price =
    Number(v.price) > 0
      ? `💰 Desde ${money(v.price, v.currency)} ${v.basis === 'POR_PERSONA' ? 'por persona' : v.basis === 'POR_PAREJA' ? 'por pareja' : 'por paquete'} (${v.occupancy.toLocaleLowerCase('es-CO')})`
      : '💰 Precio por cotizar';
  const promoText = promos
    .map(
      (x) =>
        `🎁 ${x.title}${x.minAdults === null ? ' (condiciones de adultos por confirmar)' : ''}${x.notes ? '\n' + x.notes : ''}`,
    )
    .join('\n');
  const chargeText = applicableCharges
    .map(
      (c) =>
        `• ${c.name}: ${c.amount === null ? 'valor por confirmar' : money(c.amount, c.currency)}${c.unit === 'PERSONA_NOCHE' ? ' por persona/noche' : c.unit === 'POR_NOCHE' ? ' por noche' : ''}`,
    )
    .join('\n');
  const conditions = hunterCommercialConditions(o)
    .map((c) => '• ' + c.text)
    .join('\n');
  return `🌴 ${o.title}\n✈️ ${o.origin} → ${o.destName || o.dest}\n🌙 ${p.label || p.nights + ' noches'}\n${time}\n\n🏨 ${v.name}\n${v.meal && v.meal !== 'POR_CONFIRMAR' && v.meal !== 'NO_INDICADO' ? `🍽️ ${mealName(v.meal)}\n` : ''}${price}${promoText ? '\n' + promoText : ''}\n\n✅ Incluye:\n${inc || 'Por completar'}\n\n🚫 No incluye:\n${ex || 'No informado'}${chargeText ? '\n\n⚠️ Cargos adicionales no incluidos:\n' + chargeText : ''}${conditions ? '\n\n📋 Condiciones importantes:\n' + conditions : ''}${o.commercialMessage && (!o.importedCommercialMessage || o.commercialMessage !== o.importedCommercialMessage) ? '\n\n' + o.commercialMessage : ''}\n\n📌 ${o.publicNote || 'Tarifa sujeta a disponibilidad y reconfirmación.'}${!o.availabilityConfirmed ? '\nDisponibilidad no confirmada.' : ''}${!o.priceConfirmed ? '\nPrecio de referencia no reconfirmado.' : ''}`;
};
const availableVariantText: any = whatsappText;
whatsappText = function (o, ...args) {
  return productCleanMessage(
    availableVariantText(offerAvailable({ ...o }), ...args),
  );
};
export function formatOfferMessage(
  offer: any,
  variantId: string | null = null,
  previewScope: 'all' | 'selectedVariant' = variantId
    ? 'selectedVariant'
    : 'all',
): string {
  const copy: any = JSON.parse(JSON.stringify(offer));
  if (previewScope === 'selectedVariant') {
    const variant = copy.variants.find((v: any) => v.id === variantId);
    const period =
      variant && copy.periods.find((p: any) => p.id === variant.periodId);
    return whatsappText(copy, period, variant);
  }
  return whatsappOfferText(copy);
}
export {
  money,
  datePretty,
  mealName,
  sourceDatesMessage,
  v14PeriodDates,
  offerRows,
  productCleanMessage,
};
