import { AI_EXPENSE_CATEGORIES } from '../constants/finance';
import type { AiCategoryGroup, Transaction } from '../types/finance';
import { cleanDescriptionForRule } from '../utils/formatters';

export interface AiBatchResultItem {
  idx: number;
  merchant: string;
  category: string;
  confidence: 'alta' | 'media' | 'baixa';
}

export function buildUserHistoryExamples(transactions: Transaction[]): string[] {
  const seen = new Set<string>();
  const examples: string[] = [];
  for (const tx of transactions) {
    if (tx.type !== 'despesa' || !tx.category || tx.category === 'Outros') continue;
    if (!AI_EXPENSE_CATEGORIES.includes(tx.category)) continue;
    const clean = cleanDescriptionForRule(tx.description);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    examples.push(`${clean} => ${tx.category}`);
    if (examples.length >= 35) break;
  }
  return examples;
}

export function groupUncategorizedExpenses(transactions: Transaction[]): AiCategoryGroup[] {
  const map = new Map<string, AiCategoryGroup>();
  for (const tx of transactions) {
    if (tx.type !== 'despesa') continue;
    if (tx.category && tx.category !== 'Outros') continue;
    const key = cleanDescriptionForRule(tx.description) || tx.description.trim().toUpperCase();
    if (!key) continue;
    const existing = map.get(key);
    if (existing) {
      existing.txIds.push(tx.id);
      existing.count += 1;
      existing.totalAmount += tx.amount;
    } else {
      map.set(key, {
        key,
        sampleDesc: tx.description,
        txIds: [tx.id],
        count: 1,
        totalAmount: tx.amount,
      });
    }
  }
  return Array.from(map.values()).sort((a, b) => b.totalAmount - a.totalAmount);
}

export async function categorizeBatchWithAI(
  batchGroups: AiCategoryGroup[],
  userExamples: string[],
  useSearch: boolean,
  signal?: AbortSignal
): Promise<AiBatchResultItem[]> {
  const resp = await fetch('/api/ai/categorize', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    signal,
    body: JSON.stringify({
      items: batchGroups.map((g) => ({
        sampleDesc: g.sampleDesc,
        key: g.key,
        totalAmount: g.totalAmount,
        count: g.count,
      })),
      userExamples,
      useSearch,
    }),
  });

  const data = (await resp.json().catch(() => ({}))) as {
    results?: AiBatchResultItem[];
    error?: string;
  };

  if (!resp.ok) {
    throw new Error(data.error || `Erro HTTP ${resp.status} ao consultar IA.`);
  }

  return Array.isArray(data.results) ? data.results : [];
}
