import { BUILTIN_EXPENSE_PATTERNS, PT_MONTHS } from '../constants/finance';
import type { CategorizationRule, DisplayCurrency, Transaction, TransactionType } from '../types/finance';

export function uid(): string {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

export function hashStr(str: string): string {
  let h = 0;
  const s = String(str).toLowerCase().trim();
  for (let i = 0; i < s.length; i++) {
    h = (h << 5) - h + s.charCodeAt(i);
    h |= 0;
  }
  return 'h_' + Math.abs(h).toString(36);
}

export function formatBRL(val: number): string {
  return (Number(val) || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

export function formatUSD(val: number): string {
  const n = Number(val) || 0;
  const absStr = Math.abs(n).toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `${n < 0 ? '-' : ''}US$ ${absStr}`;
}

export function formatInvMoney(val: number, currency: DisplayCurrency = 'BRL'): string {
  return currency === 'USD' ? formatUSD(val) : formatBRL(val);
}

export function formatPrice(val: number | null | undefined, currency: DisplayCurrency = 'BRL'): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const n = Number(val);
  const maxDec = Math.abs(n) < 20 ? 4 : 2;
  if (currency === 'USD') {
    return `${n < 0 ? '-' : ''}US$ ${Math.abs(n).toLocaleString('pt-BR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: maxDec,
    })}`;
  }
  return n.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 2,
    maximumFractionDigits: maxDec,
  });
}

export function formatQty(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const n = Number(val);
  if (Math.abs(n - Math.round(n)) < 1e-6) return Math.round(n).toLocaleString('pt-BR');
  return n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 6 });
}

export function formatPctSigned(val: number | null | undefined): string {
  if (val === null || val === undefined || Number.isNaN(val)) return '—';
  const n = Number(val);
  const sign = n > 0 ? '+' : '';
  return `${sign}${n.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
}

export function formatDateBR(iso: string): string {
  if (!iso || iso.length < 10) return iso || '—';
  const [y, m, d] = iso.slice(0, 10).split('-');
  return `${d}/${m}/${y}`;
}

export function formatDateTimeBR(iso: string): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleString('pt-BR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return iso;
  }
}

export function formatMonthLabel(ym: string): string {
  if (!ym || !ym.includes('-')) return ym || '—';
  const [y, m] = ym.split('-');
  const names = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  return `${names[parseInt(m, 10) - 1] || m}/${y}`;
}

export function normalizeText(str: unknown): string {
  return String(str ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .trim();
}

export function parseMoney(raw: unknown): number {
  if (typeof raw === 'number') return Number.isNaN(raw) ? NaN : raw;
  if (raw === null || raw === undefined) return NaN;
  let s = String(raw).replace(/R\$/gi, '').replace(/\s+/g, '').trim();
  if (!s || s === '-') return NaN;
  if (s.startsWith('(') && s.endsWith(')')) s = '-' + s.slice(1, -1);
  if (s.includes('.') && s.includes(',')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  }
  const n = parseFloat(s);
  return Number.isNaN(n) ? NaN : n;
}

export function parseUsNumber(raw: unknown): number {
  if (raw === null || raw === undefined) return NaN;
  let s = String(raw).trim();
  if (!s || s === '-' || s === '--' || s === '–' || s === '—' || s.toUpperCase() === 'N/A') {
    return NaN;
  }
  s = s.replace(/\$/g, '').replace(/%/g, '').replace(/\s+/g, '');
  if (s.startsWith('(') && s.endsWith(')')) s = '-' + s.slice(1, -1);
  s = s.replace(/,/g, '');
  const n = parseFloat(s);
  return Number.isNaN(n) ? NaN : n;
}

export function parseExcelDate(raw: unknown): string | null {
  if (!raw && raw !== 0) return null;
  if (raw instanceof Date && !Number.isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === 'number' && raw > 25000 && raw < 70000) {
    const utc = new Date(Math.round((raw - 25569) * 86400 * 1000));
    const y = utc.getUTCFullYear();
    const m = String(utc.getUTCMonth() + 1).padStart(2, '0');
    const d = String(utc.getUTCDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  const s = String(raw).trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
  m = s.match(/^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})/);
  if (m) {
    const yr = m[3].length === 2 ? '20' + m[3] : m[3];
    return `${yr}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }
  return null;
}

export function extractPtMonthYear(text: string): string | null {
  if (!text) return null;
  const clean = String(text).toLowerCase();
  for (const [name, num] of Object.entries(PT_MONTHS)) {
    const rx = new RegExp(`${name}(?:\\s+de\\s+|[\\s/\\-]+)(20\\d{2})`, 'i');
    const m = clean.match(rx);
    if (m) return `${m[1]}-${num}`;
  }
  return null;
}

export function getPredominantMonth(items: Array<{ date?: string }>): string | null {
  const counts: Record<string, number> = {};
  for (const it of items) {
    if (it.date && it.date.length >= 7) {
      const ym = it.date.slice(0, 7);
      counts[ym] = (counts[ym] || 0) + 1;
    }
  }
  const entries = Object.entries(counts);
  if (!entries.length) return null;
  entries.sort((a, b) => b[1] - a[1] || b[0].localeCompare(a[0]));
  return entries[0][0];
}

export function cleanDescriptionForRule(description: string): string {
  let s = normalizeText(description);
  s = s.replace(/\s*\b\d{2}\/\d{2}(?:\/\d{2,4})?\b\s*$/g, '').trim();
  s = s.replace(/\d{2}\/\d{2}(?:\/\d{2,4})?$/g, '').trim();
  s = s
    .replace(
      /^(PAY\s*-?\s*|PIX QRS\s+|PIX TRANSF\s+|DL\s*\*\s*|DM\s*\*\s*|IFD\s*\*\s*|KEE\s*\*\s*|KEETABR\s*\*\s*|99FOOD\s*\*\s*)/i,
      ''
    )
    .trim();
  s = s.replace(/[-*]+$/g, '').replace(/\s+/g, ' ').trim();
  return s;
}

export function categorizeTransaction(
  description: string,
  type: TransactionType,
  rules: CategorizationRule[]
): string {
  if (type === 'pagamento_fatura') return 'Pagamento de Fatura';
  if (type === 'transferencia_interna') return 'Transferência Interna';
  if (type === 'pix_recebido') return 'PIX Recebido';
  if (type === 'aporte_investimento') return 'Aporte Investimento';
  if (type === 'resgate_investimento') return 'Resgate Investimento';

  const normDesc = normalizeText(description);
  const cleanDesc = cleanDescriptionForRule(description);

  for (const r of rules) {
    const kw = normalizeText(r.keyword);
    if (kw && (normDesc.includes(kw) || (cleanDesc && cleanDesc.includes(kw)))) {
      return r.category;
    }
  }
  if (type === 'despesa') {
    for (const p of BUILTIN_EXPENSE_PATTERNS) {
      if (p.rx.test(normDesc) || (cleanDesc && p.rx.test(cleanDesc))) {
        return p.category;
      }
    }
  }
  if (type === 'receita') return 'Salário';
  return 'Outros';
}

export function syncTypeWithCategory(tx: Pick<Transaction, 'type' | 'category'>): boolean {
  let changed = false;
  if (tx.category === 'Transferência Interna' && tx.type !== 'transferencia_interna') {
    tx.type = 'transferencia_interna';
    changed = true;
  } else if (tx.category === 'PIX Recebido' && tx.type !== 'pix_recebido') {
    tx.type = 'pix_recebido';
    changed = true;
  } else if (tx.category === 'Pagamento de Fatura' && tx.type !== 'pagamento_fatura') {
    tx.type = 'pagamento_fatura';
    changed = true;
  } else if (tx.category === 'Aporte Investimento' && tx.type !== 'aporte_investimento') {
    tx.type = 'aporte_investimento';
    changed = true;
  } else if (tx.category === 'Resgate Investimento' && tx.type !== 'resgate_investimento') {
    tx.type = 'resgate_investimento';
    changed = true;
  }
  return changed;
}

export function formatTypeLabel(type: TransactionType): string {
  switch (type) {
    case 'despesa':
      return 'Despesa';
    case 'receita':
      return 'Receita';
    case 'pix_recebido':
      return 'PIX Recebido';
    case 'aporte_investimento':
      return 'Aporte Inv.';
    case 'resgate_investimento':
      return 'Resgate Inv.';
    case 'pagamento_fatura':
      return 'Pag. Fatura';
    case 'transferencia_interna':
      return 'Transf. Interna';
  }
}

export function roundMoney(val: number): number {
  return Math.round((Number(val) || 0) * 100) / 100;
}
