const normalizeRoute = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, ' ');

export function routeIssues(block: { origin: string; destination: string }) {
  const origin = normalizeRoute(block.origin || '');
  const destination = normalizeRoute(block.destination || '');
  const issues: string[] = [];
  if (!origin) issues.push('El origen es obligatorio.');
  if (!destination) issues.push('El destino es obligatorio.');
  if (origin && destination && origin === destination) {
    issues.push('El origen y el destino deben ser diferentes.');
  }
  return issues;
}
