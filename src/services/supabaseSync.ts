import { createClient, type SupabaseClient, type User } from '@supabase/supabase-js';
import { getDefaultRules, resolveBtgFundAssetClass } from '../constants/finance';
import type {
  BrokerName,
  CategorizationRule,
  ExpensesState,
  InvestmentsState,
  Transaction,
  UploadRecord,
} from '../types/finance';
import { normalizeText, syncTypeWithCategory } from '../utils/formatters';

const DEFAULT_SUPABASE_URL = 'https://rzfduynjqqcbalcymkgh.supabase.co';
const DEFAULT_SUPABASE_KEY = 'sb_publishable_Vo5dbKASfdJmXdvxPBzStQ_GzW53oGc';

const SUPABASE_URL =
  (import.meta.env.VITE_SUPABASE_URL as string | undefined)?.trim() || DEFAULT_SUPABASE_URL;
const SUPABASE_KEY =
  (import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined)?.trim() ||
  DEFAULT_SUPABASE_KEY;

// Legacy keys (kept only for one-time read migration for guest)
const LEGACY_EXPENSES_KEY = 'finpulse_expenses_v2';
const LEGACY_INV_KEY = 'finpulse_investments_v1';

function storageNamespace(userId: string | null): string {
  return userId ? `user_${userId}` : 'guest';
}

function expensesStorageKey(userId: string | null): string {
  return `ggg_expenses_v3_${storageNamespace(userId)}`;
}

function invStorageKey(userId: string | null): string {
  return `ggg_investments_v3_${storageNamespace(userId)}`;
}

function editTsKey(userId: string | null): string {
  return `ggg_last_edit_v3_${storageNamespace(userId)}`;
}

let cachedClient: SupabaseClient | null = null;

export function getSupabaseClient(): SupabaseClient | null {
  if (!SUPABASE_URL || !SUPABASE_KEY) return null;
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL, SUPABASE_KEY);
  }
  return cachedClient;
}

export function normalizeExpensesState(raw: unknown): ExpensesState {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<ExpensesState>;
  const transactions: Transaction[] = Array.isArray(obj.transactions)
    ? obj.transactions.map((t) => {
        const copy: Transaction = { ...t };
        syncTypeWithCategory(copy);
        return copy;
      })
    : [];
  const rules: CategorizationRule[] =
    Array.isArray(obj.rules) && obj.rules.length > 0 ? obj.rules : getDefaultRules();
  const uploads: UploadRecord[] = Array.isArray(obj.uploads) ? obj.uploads : [];
  return {
    transactions,
    rules,
    uploads,
    _schemaVersion: 3,
  };
}

export function normalizeInvestmentsState(raw: unknown): InvestmentsState {
  const obj = (raw && typeof raw === 'object' ? raw : {}) as Partial<InvestmentsState>;
  const snapshots = obj.snapshots && typeof obj.snapshots === 'object' ? obj.snapshots : {};
  // Ensure BTG Tesouro Selic Simples uses "Liquidez" class
  const cleanedSnapshots: InvestmentsState['snapshots'] = {};
  for (const [month, snap] of Object.entries(snapshots)) {
    if (!snap || !snap.brokers) continue;
    const cleanedBrokers: InvestmentsState['snapshots'][string]['brokers'] = {};
    for (const [bk, bd] of Object.entries(snap.brokers)) {
      if (!bd || !Array.isArray(bd.assets)) continue;
      cleanedBrokers[bk as BrokerName] = {
        ...bd,
        assets: bd.assets.map((a) => {
          if (
            a.broker === 'BTG' &&
            resolveBtgFundAssetClass(a.name, a.code) === 'Liquidez' &&
            a.assetClass !== 'Liquidez'
          ) {
            return { ...a, assetClass: 'Liquidez' };
          }
          return a;
        }),
      };
    }
    cleanedSnapshots[month] = { month: snap.month || month, brokers: cleanedBrokers };
  }
  return { snapshots: cleanedSnapshots };
}

export function loadLocalExpenses(userId: string | null): ExpensesState {
  try {
    const key = expensesStorageKey(userId);
    const raw = localStorage.getItem(key);
    if (raw) {
      return normalizeExpensesState(JSON.parse(raw));
    }
    // Migrate legacy single-namespace guest data once for unauthenticated guest mode only
    if (!userId) {
      const legacy = localStorage.getItem(LEGACY_EXPENSES_KEY);
      if (legacy) {
        const normalized = normalizeExpensesState(JSON.parse(legacy));
        localStorage.setItem(key, JSON.stringify(normalized));
        return normalized;
      }
    }
  } catch (err) {
    console.error('Erro ao carregar despesas locais:', err);
  }
  return {
    transactions: [],
    rules: getDefaultRules(),
    uploads: [],
    _schemaVersion: 3,
  };
}

export function loadLocalInvestments(userId: string | null): InvestmentsState {
  try {
    const key = invStorageKey(userId);
    const raw = localStorage.getItem(key);
    if (raw) {
      return normalizeInvestmentsState(JSON.parse(raw));
    }
    if (!userId) {
      const legacy = localStorage.getItem(LEGACY_INV_KEY);
      if (legacy) {
        const normalized = normalizeInvestmentsState(JSON.parse(legacy));
        localStorage.setItem(key, JSON.stringify(normalized));
        return normalized;
      }
    }
  } catch (err) {
    console.error('Erro ao carregar investimentos locais:', err);
  }
  return { snapshots: {} };
}

export function saveLocalExpenses(userId: string | null, data: ExpensesState, stampEdit = true): void {
  localStorage.setItem(expensesStorageKey(userId), JSON.stringify(data));
  if (stampEdit) {
    localStorage.setItem(editTsKey(userId), new Date().toISOString());
  }
}

export function saveLocalInvestments(
  userId: string | null,
  data: InvestmentsState,
  stampEdit = true
): void {
  localStorage.setItem(invStorageKey(userId), JSON.stringify(data));
  if (stampEdit) {
    localStorage.setItem(editTsKey(userId), new Date().toISOString());
  }
}

export function getLocalEditTimestamp(userId: string | null): number {
  const raw = localStorage.getItem(editTsKey(userId));
  return raw ? new Date(raw).getTime() : 0;
}

export function setLocalEditTimestamp(userId: string | null, iso: string): void {
  localStorage.setItem(editTsKey(userId), iso);
}

export function hasMeaningfulData(exp: ExpensesState, inv: InvestmentsState): boolean {
  return exp.transactions.length > 0 || Object.keys(inv.snapshots || {}).length > 0;
}

/**
 * Smart conflict merge: merges transactions (by hash/id), rules (by normalized keyword),
 * uploads (by id), and investment snapshots (by month + broker) so offline edits on
 * two devices never wipe each other out.
 */
export function mergeExpensesStates(
  primary: ExpensesState,
  secondary: ExpensesState
): ExpensesState {
  const txMap = new Map<string, Transaction>();
  for (const t of secondary.transactions) {
    txMap.set(t.hash || t.id, t);
  }
  for (const t of primary.transactions) {
    txMap.set(t.hash || t.id, t);
  }

  const ruleMap = new Map<string, CategorizationRule>();
  for (const r of secondary.rules) {
    ruleMap.set(normalizeText(r.keyword), r);
  }
  for (const r of primary.rules) {
    ruleMap.set(normalizeText(r.keyword), r);
  }

  const uploadMap = new Map<string, UploadRecord>();
  for (const u of secondary.uploads) {
    uploadMap.set(u.id, u);
  }
  for (const u of primary.uploads) {
    uploadMap.set(u.id, u);
  }

  return {
    transactions: Array.from(txMap.values()),
    rules: Array.from(ruleMap.values()),
    uploads: Array.from(uploadMap.values()).sort((a, b) =>
      (b.uploadedAt || '').localeCompare(a.uploadedAt || '')
    ),
    _schemaVersion: 3,
  };
}

export function mergeInvestmentsStates(
  primary: InvestmentsState,
  secondary: InvestmentsState
): InvestmentsState {
  const merged: InvestmentsState['snapshots'] = {};
  const allMonths = new Set([
    ...Object.keys(secondary.snapshots || {}),
    ...Object.keys(primary.snapshots || {}),
  ]);
  for (const month of allMonths) {
    const sSec = secondary.snapshots?.[month];
    const sPri = primary.snapshots?.[month];
    merged[month] = {
      month,
      brokers: {
        ...(sSec?.brokers || {}),
        ...(sPri?.brokers || {}),
      },
    };
  }
  return { snapshots: merged };
}

export interface CloudSyncResult {
  action: 'pushed' | 'pulled' | 'merged' | 'noop';
  expenses: ExpensesState;
  investments: InvestmentsState;
  updatedAt: string;
}

// Single-flight lock prevents duplicate concurrent sync calls on login
let inFlightSync: Promise<CloudSyncResult> | null = null;

export async function performCloudSync(
  user: User,
  localExpenses: ExpensesState,
  localInvestments: InvestmentsState,
  mode: 'auto' | 'push' | 'pull'
): Promise<CloudSyncResult> {
  if (inFlightSync && mode === 'auto') {
    return inFlightSync;
  }

  const run = async (): Promise<CloudSyncResult> => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Cliente Supabase indisponível.');

    const userId = user.id;

    if (mode === 'push') {
      const nowIso = new Date().toISOString();
      const { error } = await client.from('user_financial_data').upsert(
        {
          user_id: userId,
          expenses_data: localExpenses,
          investments_data: localInvestments,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );
      if (error) throw error;
      setLocalEditTimestamp(userId, nowIso);
      return {
        action: 'pushed',
        expenses: localExpenses,
        investments: localInvestments,
        updatedAt: nowIso,
      };
    }

    const { data: row, error: fetchErr } = await client
      .from('user_financial_data')
      .select('expenses_data, investments_data, updated_at')
      .eq('user_id', userId)
      .maybeSingle();

    if (fetchErr) throw fetchErr;

    const cloudExp = row?.expenses_data
      ? normalizeExpensesState(row.expenses_data)
      : normalizeExpensesState({});
    const cloudInv = row?.investments_data
      ? normalizeInvestmentsState(row.investments_data)
      : normalizeInvestmentsState({});
    const cloudHas = Boolean(row) && hasMeaningfulData(cloudExp, cloudInv);
    const localHas = hasMeaningfulData(localExpenses, localInvestments);
    const cloudIso = row?.updated_at || new Date().toISOString();

    if (mode === 'pull') {
      if (!cloudHas) {
        return {
          action: 'noop',
          expenses: localExpenses,
          investments: localInvestments,
          updatedAt: cloudIso,
        };
      }
      saveLocalExpenses(userId, cloudExp, false);
      saveLocalInvestments(userId, cloudInv, false);
      setLocalEditTimestamp(userId, cloudIso);
      return {
        action: 'pulled',
        expenses: cloudExp,
        investments: cloudInv,
        updatedAt: cloudIso,
      };
    }

    // Auto sync: safe per-user behavior with merge on conflict
    if (!cloudHas && localHas) {
      const nowIso = new Date().toISOString();
      const { error } = await client.from('user_financial_data').upsert(
        {
          user_id: userId,
          expenses_data: localExpenses,
          investments_data: localInvestments,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );
      if (error) throw error;
      setLocalEditTimestamp(userId, nowIso);
      return {
        action: 'pushed',
        expenses: localExpenses,
        investments: localInvestments,
        updatedAt: nowIso,
      };
    }

    if (cloudHas && !localHas) {
      saveLocalExpenses(userId, cloudExp, false);
      saveLocalInvestments(userId, cloudInv, false);
      setLocalEditTimestamp(userId, cloudIso);
      return {
        action: 'pulled',
        expenses: cloudExp,
        investments: cloudInv,
        updatedAt: cloudIso,
      };
    }

    if (cloudHas && localHas) {
      const cloudTs = new Date(row?.updated_at || 0).getTime();
      const localTs = getLocalEditTimestamp(userId);
      const primaryExp = localTs >= cloudTs ? localExpenses : cloudExp;
      const secondaryExp = localTs >= cloudTs ? cloudExp : localExpenses;
      const primaryInv = localTs >= cloudTs ? localInvestments : cloudInv;
      const secondaryInv = localTs >= cloudTs ? cloudInv : localInvestments;

      const mergedExp = mergeExpensesStates(primaryExp, secondaryExp);
      const mergedInv = mergeInvestmentsStates(primaryInv, secondaryInv);
      const nowIso = new Date().toISOString();

      const { error } = await client.from('user_financial_data').upsert(
        {
          user_id: userId,
          expenses_data: mergedExp,
          investments_data: mergedInv,
          updated_at: nowIso,
        },
        { onConflict: 'user_id' }
      );
      if (error) throw error;

      saveLocalExpenses(userId, mergedExp, false);
      saveLocalInvestments(userId, mergedInv, false);
      setLocalEditTimestamp(userId, nowIso);

      return {
        action: 'merged',
        expenses: mergedExp,
        investments: mergedInv,
        updatedAt: nowIso,
      };
    }

    return {
      action: 'noop',
      expenses: localExpenses,
      investments: localInvestments,
      updatedAt: new Date().toISOString(),
    };
  };

  const promise = run();
  if (mode === 'auto') {
    inFlightSync = promise;
    promise.finally(() => {
      if (inFlightSync === promise) inFlightSync = null;
    });
  }
  return promise;
}
