"""Offline cross-repository contract checks. Does not run Next.js."""
from pathlib import Path
import sys
ui=Path(sys.argv[1])/'components/offers-manager'
server=Path(__file__).resolve().parents[2]/'src/modules/offers-manager/catalog'
page=(ui/'OffersPortalPage.tsx').read_text()
offers=(ui/'ExtraordinaryOffers.tsx').read_text()
badge=(ui/'OfferBadge.tsx').read_text()
router=(server/'hunter-catalog.controller.ts').read_text()
store=(server/'alert-store.ts').read_text()
assert 'value="extraordinarias"' in page and 'alerts.count' not in page
assert 'localStorage' not in offers and 'sin ver' not in offers and 'api.get' not in badge
assert 'protocol !== 64' in offers and 'protocol: 64' in store
for path in ['verify','activity','report','status']:
    route='native/catalog/extraordinary/'+path
    assert route in offers and route in router,route
for label in ['Verificar ahora','Reportar que ya no aplica','Ver hotel','Ver vuelo','No incluye traslados.', 'canHistory']:
    assert label in offers,label
print('OK contrato estático del portal V6.4 · pestaña, permisos, enlaces, verificación, reporte y sin avisos')
