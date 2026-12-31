export type TransactionType =
  | 'despesa'
  | 'receita'
  | 'pix_recebido'
  | 'aporte_investimento'
  | 'resgate_investimento'
  | 'pagamento_fatura'
  | 'transferencia_interna';

export type DateMode = 'competencia' | 'compra';
export type AppTab = 'dashboard' | 'transactions' | 'import' | 'investments';

export interface Transaction {
  id: string;
  date: string; // YYYY-MM-DD
  billingMonth: string; // YYYY-MM
  description: string;
  origin: string;
  type: TransactionType;
  category: string;
  amount: number;
  hash: string;
  uploadId?: string;
  manualCategory?: boolean;
}

export interface CategorizationRule {
  id: string;
  keyword: string;
  category: string;
}

export interface UploadRecord {
  id: string;
  fileName: string;
  formatLabel: string;
  origin: string;
  billingMonth: string;
  isVariableMonth: boolean;
  uploadedAt: string;
  addedCount: number;
  duplicatesCount: number;
}

export interface ExpensesState {
  transactions: Transaction[];
  rules: CategorizationRule[];
  uploads: UploadRecord[];
  _schemaVersion?: number;
}

export interface ParsedTransactionDraft {
  date: string;
  billingMonth: string;
  description: string;
  origin: string;
  type: TransactionType;
  category: string;
  amount: number;
}

export interface ParsedBatch {
  fileName: string;
  formatLabel: string;
  origin: string;
  billingMonth: string;
  isVariableMonth: boolean;
  items: ParsedTransactionDraft[];
  processedItems: Transaction[];
  duplicatesCount: number;
}

export type BrokerName = 'BTG' | 'Clear' | 'Avenue';
export type BrokerFilter = 'ALL' | BrokerName;
export type DisplayCurrency = 'BRL' | 'USD';

export interface InvestmentAsset {
  id: string;
  broker: BrokerName;
  assetClass: string;
  name: string;
  code: string;
  quantity: number | null;
  price?: number | null;
  unitPrice?: number | null;
  grossValue: number;
  netValue: number;
  prevNetValue?: number | null;
  monthReturnPct?: number | null;
  nominalVariation?: number | null;
  manualFlow?: number;
  originalCurrency?: DisplayCurrency;
  originalPrice?: number | null;
  originalUnitPrice?: number | null;
  originalGrossValue?: number;
  originalNetValue?: number;
  originalPrevValue?: number | null;
  details?: string;
}

export interface BrokerSnapshotSummary {
  prevNetTotal?: number | null;
  originalPrevNetTotal?: number | null;
  dividendsUsd?: number;
  clearProventos?: number;
  [key: string]: unknown;
}

export interface BrokerSnapshot {
  broker: BrokerName;
  fileName: string;
  importedAt: string;
  currency?: DisplayCurrency;
  fxRate?: number;
  fxSource?: string;
  netFlow?: number;
  assets: InvestmentAsset[];
  summary?: BrokerSnapshotSummary;
}

export interface MonthSnapshot {
  month: string; // YYYY-MM
  brokers: Partial<Record<BrokerName, BrokerSnapshot>>;
}

export interface InvestmentsState {
  snapshots: Record<string, MonthSnapshot>;
}

export interface ParsedPdfInvestmentResult {
  broker: BrokerName;
  fileName: string;
  month: string;
  currency: DisplayCurrency;
  fxRate: number;
  fxSource: string;
  netFlow: number;
  assets: InvestmentAsset[];
  summary?: BrokerSnapshotSummary;
  warnings: string[];
  rfDebugLines: string[];
}

export interface PortfolioMonthPoint {
  month: string;
  currency: DisplayCurrency;
  grossTotal: number;
  netTotal: number;
  prevNetTotal: number | null;
  netFlow: number;
  compFlow: number;
  cumFlow: number;
  variationBrl: number | null;
  variationPct: number | null;
  monthGainBrl: number | null;
  cumGainBrl: number | null;
  monthReturnPct: number | null;
  cumReturnPct: number;
  dividendsUsd: number;
  clearProventos: number;
  fxRate: number | null;
  missingBrokers: BrokerName[];
  gapNotes: string[];
  byClass: Record<string, number>;
  assets: InvestmentAsset[];
}

export interface AssetAnalytics {
  prevNet: number | null;
  monthGainBrl: number | null;
  monthReturnPct: number | null;
  cumReturnPct: number | null;
  cumGainBrl: number | null;
}

export interface AiCategoryGroup {
  key: string;
  sampleDesc: string;
  txIds: string[];
  count: number;
  totalAmount: number;
}

export interface AiCategorizationSuggestion {
  key: string;
  sampleDesc: string;
  txIds: string[];
  count: number;
  totalAmount: number;
  merchant: string;
  category: string;
  confidence: 'alta' | 'media' | 'baixa';
  selected: boolean;
}

export type CloudSyncStatus = 'logged_out' | 'offline' | 'syncing' | 'synced' | 'error';

export interface ToastMessage {
  id: string;
  message: string;
  type: 'success' | 'error' | 'warning' | 'info';
}
