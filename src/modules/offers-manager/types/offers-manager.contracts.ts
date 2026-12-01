import type {
  OfferRecord,
  OffersWorkspaceSnapshot,
} from './offers-manager.native.types';
/** Wire contracts. Dates emitted by Prisma are ISO strings after Nest serialization. */
export interface ProductImportRecord {
  text: string;
  title?: string;
  dates?: string;
  payment?: string;
  assembly?: string;
  origin?: 'MDE' | 'BOG' | 'CLO' | 'CTG' | '';
  file?: string;
  row?: number;
}
export interface PreparedProductRow {
  index: number;
  offer: OfferRecord;
  duplicateId: string | null;
  replaceId?: string | null;
}
export interface ProductImportPreview {
  rows: PreparedProductRow[];
}
export interface ProductImportCommit extends OffersWorkspaceSnapshot {
  created: string[];
  updated: string[];
}
export interface OfferDiagnostics {
  blockers: string[];
  warnings: string[];
}
export interface OfferMessage {
  text: string;
  mode: 'ORIGINAL_EXCEL' | 'ESTRUCTURADO';
}
export interface OffersHistorySummary {
  revision: number;
  actor: string;
  action: string;
  createdAt: string;
  summary: string;
}
export interface OffersHistoryPage {
  items: OffersHistorySummary[];
  hasMore: boolean;
}
export interface HunterSyncStatus {
  enabled: boolean;
  running: boolean;
  configurationError: string | null;
  lastSuccessAt: string | null;
  lastError: string | null;
  totalRates: number;
  captures: { date: string; rates: number; updatedAt: string }[];
}
export interface HunterSyncAccepted {
  accepted: boolean;
  running?: boolean;
  disabled?: boolean;
  error?: string | null;
}
export interface HunterCatalogSnapshot {
  serverEpoch: number;
  hotels: Record<string, unknown>[];
  visibleHotels: Record<string, unknown>[];
  rows: Record<string, unknown>[];
  metadata: Record<string, unknown>;
  status: HunterSyncStatus;
}
export interface HunterMessage {
  text: string;
  eligible: boolean;
  issues: string[];
}
export interface HunterDerivedOffer {
  existing: boolean;
  offerId: string;
  snapshot: OffersWorkspaceSnapshot;
}
