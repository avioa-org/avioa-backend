# Offers Manager native backend — Phase 5

This module shares the portal's JWT/ACTIVE user validation, permissions, Prisma client and PostgreSQL database. The existing workspace/history/provenance tables remain the source of truth. No independent application, authentication or persistence has been introduced.

## Install and code generation

Use the existing package lock. Install dependencies, then generate the Prisma client before building. `SKIP_ENV_VALIDATION=true` can be used for code generation/build to avoid loading environment files; Prisma still needs a syntactically valid datasource URL for its configuration. Code generation and schema validation do not apply migrations or connect to a database. The existing application runtime still needs its normal corporate configuration when it is eventually deployed with authorization.

The existing dev migration `20261121_hunter_sync` creates `offers_hunter_captures` and `offers_hunter_sync_state`. No second migration is added. Inspect actual schema and migration history and obtain backups before applying it anywhere outside a disposable test environment. No production migration has been executed. The existing deployment workflow and entrypoint run migrate deploy automatically; do not deploy this package without the separate schema/backup review and authorization. Those operational files remain unchanged.

## Native contracts

- `GET /offers-manager/native/session`, `GET/PUT /offers-manager/native/state`: existing wire contracts preserved.
- `GET /offers-manager/native/history`, `GET /offers-manager/native/history/:revision`: existing array/detail contracts preserved.
- `GET /offers-manager/native/history-page?offset=0`: 25 summaries and hasMore.
- `POST /offers-manager/native/offers/diagnostics`, `POST /offers-manager/native/offers/message`: structural validation and recovered commercial diagnostics/messages.
- `GET /offers-manager/native/catalog`: masters, source rows, effective visibleHotels, metadata/status and serverEpoch under RepeatableRead.
- `POST /offers-manager/native/catalog/message`, `POST /offers-manager/native/catalog/derived-offer`: explicit package selection and idempotent CAZ-V2 copy.
- `GET /offers-manager/hunter/status`, `POST /offers-manager/hunter/sync`: readonly-source integration, no new searches.
- Existing `/offers-manager/product-import/preview|commit` now use native preparation and the shared CAS writer. `export-full` streams compatible NDJSON. Legacy revision/statuses output is retained for state.
- Eleven GET routes under `/ofertas-api` preserve the recovered OpenAPI commercial contract. This is not the Simulator BOT.

Nest's existing global `/api/v1` prefix still applies. The current frontend proxy must be explicitly extended in Phase 6 to allow new routes; the five existing native routes remain compatible.

## Data and concurrency

Original JSON assets are loaded as data, never HTML or executed scripts. Captures and synchronization state cannot be replaced by manual offer writes. Unknown JSON metadata is retained, including properties on matching nested IDs. Removed nested entities are not silently restored. Version/report ownership and limits are validated server-side. Commercial incompleteness remains a diagnostic, not a new approval workflow.

The original CAS remains mandatory. Lock 894612 coordinates it with the legacy adapter and initial importer. Workspace update and audit snapshot commit together; any failure rolls back both. Lock 894613 coordinates Cazador synchronization between instances. Source requests use the original cut/pagination/validation rules and retain absent rows even on full sync. Scheduler is inactive unless `CAZADOR_SYNC_ENABLED=true`; credentials stay server-side.

## Tests

`npm run test:offers` runs the isolated suite. Without an explicit test database, PostgreSQL suites are reported as skipped, never passed. `npm run test:offers:integration` requires `OFFERS_TEST_DATABASE_URL` to point to an explicitly disposable loopback database named `offers_phase5_test`. These integration tests clear the five Offers fixture tables and are not safe for any persistent environment. They refuse production hosts/names and never fall back to DATABASE_URL or .env.

All HTTP sources in tests are mocks. Fixtures include outputs computed from recovered pure functions, not from the monolithic runtime. The initial importer test overrides dotenv configuration to a nonexistent fixture path. No test auto-starts Cazador jobs or performs searches.

## Reconciliation with dev

The native scheduler is registered in OffersHunterNativeSyncModule. The legacy infrastructure service delegates status and trigger to it, and retains compatibility HTML rendering. Manual full refresh is preserved (HTTP 202). The commercial API keeps both configured SHA-256 token digests and its 11 routes. The legacy simulation query endpoint remains protected for backend compatibility; no native page or proxy exposes the simulator and runtime HTML is not augmented with it. Existing dev schema, migration history, asset paths and OpenAPI document are retained.

## Transition

Legacy HTML/assets/adapter remain for existing consumers. The new services do not import or execute them. Retired approval returns410, initialize returns409, and workbook-sync remains intercepted. canApprove is technical compatibility only. No frontend, remote repository, production database or deployment has been modified.
