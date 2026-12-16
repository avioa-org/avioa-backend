export const recipients = [
  'Asesor comercial',
  'Proveedor (hotel, operador o aerolínea)',
  'Compañero de aVioa',
] as const;

export const purposes = [
  'Solicitar revisión o corrección',
  'Pedir confirmación o información',
  'Solicitar documentos',
  'Hacer seguimiento',
  'Reportar un problema',
  'Solicitar o informar un pago',
  'Otro mensaje',
] as const;

export type Draft = { subject: string; body: string; question: string };
