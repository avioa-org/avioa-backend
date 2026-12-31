import sys
from pathlib import Path
here=Path(__file__).resolve().parent
sys.path.insert(0,str(here))
import ui
base=Path(sys.argv[1])/'components/offers-manager'
p=base/'OffersPortalPage.tsx'
s=p.read_text()
assert s.startswith('"use client";\n')
s=s.replace('"use client";\n','"use client";\nimport { Portal66 } from "./Portal66";\n',1)
s=s.replace('  const alerts = useExtraordinary(activeTab === "extraordinarias");',
            '  const pilot = process.env.NEXT_PUBLIC_AVIOA_V661 === "1";\n  const alerts = useExtraordinary(!pilot && activeTab === "extraordinarias");')
s=s.replace('<ExtraordinaryOffers alerts={alerts} />','{pilot ? <Portal66 /> : <ExtraordinaryOffers alerts={alerts} />}')
assert 'const pilot =' in s and 'pilot ? <Portal66' in s and 'alerts.count' not in s
p.write_text(s)
(base/'Portal66.tsx').write_text((here/'Portal66.tsx.in').read_text())
(base/'view66.mjs').write_text(ui.module())
(base/'view66.d.mts').write_text('export function mount(host: HTMLElement, api: (path: "feed"|"request", body?: unknown)=>Promise<unknown>): ()=>void;\n')
print('OK pestaña privada V6.6.1 y componente compartido')
