import * as XLSX from 'xlsx';
import type {
  CategorizationRule,
  ParsedBatch,
  ParsedTransactionDraft,
  Transaction,
  TransactionType,
} from '../types/finance';
import {
  categorizeTransaction,
  extractPtMonthYear,
  getPredominantMonth,
  hashStr,
  normalizeText,
  parseExcelDate,
  parseMoney,
  roundMoney,
  syncTypeWithCategory,
  uid,
} from '../utils/formatters';

export function isOle2Encrypted(buffer: ArrayBuffer): boolean {
  const bytes = new Uint8Array(buffer);
  if (bytes.length < 512) return false;
  const isOle =
    bytes[0] === 0xd0 &&
    bytes[1] === 0xcf &&
    bytes[2] === 0x11 &&
    bytes[3] === 0xe0;
  if (!isOle) return false;
  let str = '';
  const limit = Math.min(bytes.length, 65536);
  for (let i = 0; i < limit; i++) {
    str += String.fromCharCode(bytes[i]);
  }
  return str.includes('E\x00n\x00c\x00r\x00y\x00p\x00t\x00i\x00o\x00n\x00I\x00n\x00f\x00o');
}

function parseContaItau(
  rows: unknown[][],
  fileName: string,
  rules: CategorizationRule[]
): Omit<ParsedBatch, 'processedItems' | 'duplicatesCount'> {
  let headerIdx = -1;
  let colDate = 0;
  let colDesc = 1;
  let colVal = 3;

  for (let i = 0; i < Math.min(rows.length, 25); i++) {
    const norm = (rows[i] || []).map((c) => normalizeText(c));
    const dIdx = norm.findIndex((c) => c === 'DATA');
    const lIdx = norm.findIndex((c) => c.includes('LANCAMENTO'));
    const vIdx = norm.findIndex((c) => c.includes('VALOR'));
    if (dIdx !== -1 && lIdx !== -1 && vIdx !== -1) {
      headerIdx = i;
      colDate = dIdx;
      colDesc = lIdx;
      colVal = vIdx;
      break;
    }
  }

  const items: ParsedTransactionDraft[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || !r.length) continue;
    const date = parseExcelDate(r[colDate]);
    const desc = String(r[colDesc] ?? '').trim();
    const val = parseMoney(r[colVal]);
    if (!date || !desc || Number.isNaN(val)) continue;

    const normDesc = normalizeText(desc);
    if (
      normDesc.includes('SALDO ANTERIOR') ||
      normDesc.includes('SALDO TOTAL DISPONIVEL')
    ) {
      continue;
    }

    let type: TransactionType = val < 0 ? 'despesa' : 'receita';
    const amount = roundMoney(Math.abs(val));

    if (normDesc.includes('FATURA PAGA')) {
      type = 'pagamento_fatura';
    } else if (normDesc.includes('REMUNERACAO/SALARIO')) {
      type = 'receita';
    } else if (
      val > 0 &&
      (normDesc.startsWith('PIX RECEB') || normDesc.includes('PIX TRANSF'))
    ) {
      type = 'pix_recebido';
    }

    const category = categorizeTransaction(desc, type, rules);
    items.push({
      date,
      billingMonth: date.slice(0, 7),
      description: desc,
      origin: 'Conta Itaú',
      type,
      category,
      amount,
    });
  }

  return {
    fileName,
    formatLabel: 'Extrato Conta Corrente Itaú',
    origin: 'Conta Itaú',
    billingMonth: items.length
      ? items[0].billingMonth
      : new Date().toISOString().slice(0, 7),
    isVariableMonth: true,
    items,
  };
}

function parseCartaoItau(
  rows: unknown[][],
  sheetName: string,
  fileName: string,
  rules: CategorizationRule[]
): Omit<ParsedBatch, 'processedItems' | 'duplicatesCount'> {
  let billingMonth: string | null = null;
  const sheetMatch = String(sheetName).match(/(\d{2})[-/](\d{2,4})/);
  if (sheetMatch) {
    const mm = sheetMatch[1];
    const yy = sheetMatch[2].length === 2 ? '20' + sheetMatch[2] : sheetMatch[2];
    billingMonth = `${yy}-${mm}`;
  }
  if (!billingMonth) {
    const headerText = rows.slice(0, 14).flat().join(' ');
    billingMonth = extractPtMonthYear(headerText) || extractPtMonthYear(fileName);
  }
  if (!billingMonth) billingMonth = new Date().toISOString().slice(0, 7);

  let headerIdx = -1;
  let colDate = 1;
  let colDesc = 2;
  let colParc = 3;
  let colVal = 4;

  for (let i = 0; i < Math.min(rows.length, 30); i++) {
    const norm = (rows[i] || []).map((c) => normalizeText(c));
    const dIdx = norm.findIndex((c) => c === 'DATA');
    const lIdx = norm.findIndex((c) => c.includes('LANCAMENTO'));
    const vIdx = norm.findIndex((c) => c === 'VALOR');
    if (dIdx !== -1 && lIdx !== -1 && vIdx !== -1) {
      headerIdx = i;
      colDate = dIdx;
      colDesc = lIdx;
      colVal = vIdx;
      colParc = norm.findIndex((c) => c.includes('PARCELAMENTO'));
      break;
    }
  }

  const items: ParsedTransactionDraft[] = [];
  for (let i = headerIdx + 1; i < rows.length; i++) {
    const r = rows[i];
    if (!r || !r.length) continue;
    const rawText = r.map((c) => normalizeText(c)).join(' ');
    if (rawText.includes('IMPORTANTE SABER')) break;

    const date = parseExcelDate(r[colDate]);
    const baseDesc = String(r[colDesc] ?? '').trim();
    const parc = colParc !== -1 ? String(r[colParc] ?? '').trim() : '';
    const val = parseMoney(r[colVal]);

    if (!date || !baseDesc || Number.isNaN(val)) continue;

    const normDesc = normalizeText(baseDesc);
    if (
      normDesc.includes('PAGAMENTO EFETUADO') ||
      normDesc.includes('PAGAMENTO COM SALDO') ||
      normDesc.includes('PAGAMENTO DE FATURA') ||
      normDesc.includes('PAGAMENTO RECEBIDO') ||
      normDesc.includes('CONTROLE DE SALDO') ||
      normDesc.includes('SUBTOTAL')
    ) {
      continue;
    }

    const description = parc && parc !== '-' ? `${baseDesc} (${parc})` : baseDesc;
    const type: TransactionType = 'despesa';
    const category = categorizeTransaction(description, type, rules);

    items.push({
      date,
      billingMonth,
      description,
      origin: 'Cartão Itaú',
      type,
      category,
      amount: roundMoney(val),
    });
  }

  return {
    fileName,
    formatLabel: 'Fatura Cartão de Crédito Itaú',
    origin: 'Cartão Itaú',
    billingMonth,
    isVariableMonth: false,
    items,
  };
}

function parseCartaoBTG(
  rows: unknown[][],
  fileName: string,
  rules: CategorizationRule[]
): Omit<ParsedBatch, 'processedItems' | 'duplicatesCount'> {
  const topText = rows.slice(0, 20).flat().join(' ');
  let fallbackMonth = extractPtMonthYear(topText);
  if (!fallbackMonth) {
    const fnMatch = fileName.match(/(20\d{2})[-_](\d{2})/);
    if (fnMatch) fallbackMonth = `${fnMatch[1]}-${fnMatch[2]}`;
  }
  if (!fallbackMonth) fallbackMonth = new Date().toISOString().slice(0, 7);

  let sectionIdx = -1;
  for (let i = 0; i < rows.length; i++) {
    const line = (rows[i] || []).map((c) => normalizeText(c)).join(' ');
    if (line.includes('TOTAL DE COMPRAS E DESPESAS')) {
      sectionIdx = i;
      break;
    }
  }

  let headerIdx = -1;
  let colDate = 0;
  let colDesc = 1;
  let colVal = 2;
  const startSearch = sectionIdx !== -1 ? sectionIdx : 0;

  for (let i = startSearch; i < Math.min(rows.length, startSearch + 15); i++) {
    const norm = (rows[i] || []).map((c) => normalizeText(c));
    const dIdx = norm.findIndex((c) => c === 'DATA');
    const descIdx = norm.findIndex((c) => c.includes('DESCRICAO'));
    const vIdx = norm.findIndex((c) => c === 'VALOR');
    if (dIdx !== -1 && descIdx !== -1 && vIdx !== -1) {
      headerIdx = i;
      colDate = dIdx;
      colDesc = descIdx;
      colVal = vIdx;
      break;
    }
  }

  const items: ParsedTransactionDraft[] = [];
  if (headerIdx !== -1) {
    let emptyStreak = 0;
    for (let i = headerIdx + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const nonEmpty = r.some((c) => String(c ?? '').trim() !== '');
      if (!nonEmpty) {
        emptyStreak++;
        if (emptyStreak >= 2 && items.length > 0) break;
        continue;
      }
      emptyStreak = 0;

      const date = parseExcelDate(r[colDate]);
      const desc = String(r[colDesc] ?? '').trim();
      const val = parseMoney(r[colVal]);
      if (!date || !desc || Number.isNaN(val)) continue;

      const normDesc = normalizeText(desc);
      if (normDesc.includes('PAGAMENTO DE FATURA')) continue;

      const type: TransactionType = 'despesa';
      const category = categorizeTransaction(desc, type, rules);

      items.push({
        date,
        billingMonth: fallbackMonth,
        description: desc,
        origin: 'Cartão BTG',
        type,
        category,
        amount: roundMoney(val),
      });
    }
  }

  const billingMonth = getPredominantMonth(items) || fallbackMonth;
  items.forEach((it) => {
    it.billingMonth = billingMonth;
  });

  return {
    fileName,
    formatLabel: 'Fatura Cartão de Crédito BTG',
    origin: 'Cartão BTG',
    billingMonth,
    isVariableMonth: false,
    items,
  };
}

function parseGenericSheet(
  rows: unknown[][],
  fileName: string,
  rules: CategorizationRule[]
): Omit<ParsedBatch, 'processedItems' | 'duplicatesCount'> {
  const items: ParsedTransactionDraft[] = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i] || [];
    let date: string | null = null;
    let val = NaN;
    let desc = '';
    for (const c of r) {
      const str = String(c ?? '').trim();
      if (!str) continue;
      if (!date) {
        const parsedDate: string | null = parseExcelDate(c);
        if (parsedDate) {
          date = parsedDate;
          continue;
        }
      }
      if (Number.isNaN(val) && /^-?R?\$?\s*\(?[\d.,]+\)?$/.test(str) && /\d/.test(str)) {
        val = parseMoney(c);
      } else if (str.length > desc.length) {
        desc = str;
      }
    }
    if (date && desc && !Number.isNaN(val)) {
      const type: TransactionType = val < 0 ? 'despesa' : 'receita';
      const amount = roundMoney(Math.abs(val));
      items.push({
        date,
        billingMonth: date.slice(0, 7),
        description: desc,
        origin: 'Outros',
        type,
        category: categorizeTransaction(desc, type, rules),
        amount,
      });
    }
  }
  return {
    fileName,
    formatLabel: 'Planilha / CSV Genérico',
    origin: 'Outros',
    billingMonth: items.length
      ? items[0].billingMonth
      : new Date().toISOString().slice(0, 7),
    isVariableMonth: true,
    items,
  };
}

export function detectAndParseWorkbook(
  buffer: ArrayBuffer,
  fileName: string,
  rules: CategorizationRule[]
): Omit<ParsedBatch, 'processedItems' | 'duplicatesCount'> {
  const wb = XLSX.read(buffer, { type: 'array', cellDates: false });
  const sheetNames = wb.SheetNames;

  // 1) Fatura Cartão BTG
  const btgSheetName =
    sheetNames.find((n) => normalizeText(n) === 'TITULAR') || sheetNames[0];
  const btgRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[btgSheetName], {
    header: 1,
    raw: true,
    defval: '',
  });
  const btgText = normalizeText(btgRows.slice(0, 40).flat().join(' '));
  if (
    normalizeText(btgSheetName) === 'TITULAR' ||
    (btgText.includes('FATURA CARTAO DE CREDITO') &&
      btgText.includes('TOTAL DE COMPRAS E DESPESAS'))
  ) {
    return parseCartaoBTG(btgRows, fileName, rules);
  }

  // 2) Fatura Cartão Itaú
  const itauCardSheet = sheetNames.find((n) => normalizeText(n).startsWith('FATURA'));
  if (itauCardSheet) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[itauCardSheet], {
      header: 1,
      raw: true,
      defval: '',
    });
    return parseCartaoItau(rows, itauCardSheet, fileName, rules);
  }

  // 3) Conta Corrente Itaú
  const itauAccSheet = sheetNames.find((n) => normalizeText(n).includes('LANCAMENTOS'));
  if (itauAccSheet) {
    const rows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[itauAccSheet], {
      header: 1,
      raw: true,
      defval: '',
    });
    return parseContaItau(rows, fileName, rules);
  }

  // Inspect headers on first sheet
  const firstRows = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[sheetNames[0]], {
    header: 1,
    raw: true,
    defval: '',
  });
  for (let i = 0; i < Math.min(firstRows.length, 25); i++) {
    const line = (firstRows[i] || []).map((c) => normalizeText(c)).join('|');
    if (
      line.includes('DATA') &&
      line.includes('LANCAMENTO') &&
      line.includes('PARCELAMENTO') &&
      line.includes('VALOR')
    ) {
      return parseCartaoItau(firstRows, sheetNames[0], fileName, rules);
    }
    if (
      line.includes('DATA') &&
      line.includes('LANCAMENTO') &&
      line.includes('VALOR (R$)')
    ) {
      return parseContaItau(firstRows, fileName, rules);
    }
  }

  return parseGenericSheet(firstRows, fileName, rules);
}

export function computeHashesAndDeduplicate(
  draftBatch: Omit<ParsedBatch, 'processedItems' | 'duplicatesCount'>,
  existingTransactions: Transaction[]
): ParsedBatch {
  const existingHashes = new Set(existingTransactions.map((t) => t.hash));
  const dayCounters: Record<string, number> = {};
  const validItems: Transaction[] = [];
  let duplicatesCount = 0;

  for (const item of draftBatch.items) {
    const bm = draftBatch.isVariableMonth
      ? item.date.slice(0, 7)
      : draftBatch.billingMonth;
    const baseKey = `${item.origin}|${item.date}|${item.description}|${item.amount.toFixed(2)}|${bm}`;
    dayCounters[baseKey] = (dayCounters[baseKey] || 0) + 1;
    const uniqueHash = hashStr(`${baseKey}|#${dayCounters[baseKey]}`);

    if (existingHashes.has(uniqueHash)) {
      duplicatesCount++;
    } else {
      const newItem: Transaction = {
        ...item,
        id: uid(),
        billingMonth: bm,
        hash: uniqueHash,
      };
      syncTypeWithCategory(newItem);
      validItems.push(newItem);
    }
  }

  return {
    ...draftBatch,
    processedItems: validItems,
    duplicatesCount,
  };
}
