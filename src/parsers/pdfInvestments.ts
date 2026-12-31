// @ts-nocheck
import * as pdfjsLib from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { EN_MONTHS, PT_MONTHS, resolveBtgFundAssetClass } from "../constants/finance";
import { fetchUsdBrlForMonth } from "../services/fxService";
import { normalizeText, parseUsNumber } from "../utils/formatters";
import type { InvestmentAsset, ParsedPdfInvestmentResult } from "../types/finance";

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

    // --- BTG PDF Text Normalization (handles \u0000 for 'a' and 'fi' ligatures) ---
    function fixBtgText(str) {
      if (!str) return '';
      let s = String(str);
      // 1. Replace common 'fi' ligatures encoded as \u0000
      s = s
        .replace(/\u0000x/gi, 'fix')
        .replace(/\u0000nanc/gi, 'financ')
        .replace(/con\u0000/gi, 'confi')
        .replace(/o\u0000c/gi, 'ofic')
        .replace(/per\u0000l/gi, 'perfil')
        .replace(/certi\u0000c/gi, 'certific')
        .replace(/identi\u0000c/gi, 'identific')
        .replace(/simpli\u0000c/gi, 'simplific')
        .replace(/classi\u0000c/gi, 'classific')
        .replace(/especi\u0000c/gi, 'especific')
        .replace(/bene\u0000c/gi, 'benefic')
        .replace(/gr[\u0000aá]\u0000c/gi, 'gráfic')
        .replace(/de\u0000n/gi, 'defin')
        .replace(/re\u0000n/gi, 'refin')
        .replace(/\u0000nal/gi, 'final')
        .replace(/\u0000lial/gi, 'filial')
        .replace(/portf[oó]lio/gi, 'Portfólio');
      // 2. Remaining \u0000 in BTG PDFs are lowercase 'a'
      s = s.replace(/\u0000/g, 'a');
      // 3. Normalize whitespace
      return s.replace(/\s+/g, ' ').trim();
    }

    function parseBtgNumber(raw) {
      if (raw === null || raw === undefined) return NaN;
      let s = String(raw).trim();
      if (!s || s === '-' || s === '–' || s === '—' || s.toUpperCase() === 'N/A') return 0;
      s = s.replace(/R\$/gi, '').replace(/%/g, '').replace(/\s+/g, '');
      if (s.startsWith('(') && s.endsWith(')')) s = '-' + s.slice(1, -1);
      if (s.includes('.') && s.includes(',')) {
        if (s.lastIndexOf(',') > s.lastIndexOf('.')) s = s.replace(/\./g, '').replace(',', '.');
        else s = s.replace(/,/g, '');
      } else if (s.includes(',')) {
        s = s.replace(',', '.');
      }
      const n = parseFloat(s);
      return isNaN(n) ? NaN : n;
    }

    function extractBtgNumTokens(str) {
      // Strip dates and CNPJs first so they never get parsed as numeric columns
      const cleaned = String(str || '')
        .replace(/\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g, ' ')
        .replace(/\b\d{2}\/\d{2}\/\d{2,4}\b/g, ' ')
        .replace(/R\$/gi, ' ');
      const tokens = [];
      const rx = /(?:^|\s)(-?\d{1,3}(?:\.\d{3})*,\d+%?|-?\d+(?:,\d+)?%|-\s*(?=\s|$)|(?<![A-Za-z0-9/.-])-?\d+(?=\s|$))/g;
      let m;
      while ((m = rx.exec(cleaned)) !== null) {
        const raw = m[1].trim();
        if (raw === '-') {
          tokens.push({ raw, value: 0, isDash: true, isPct: false });
        } else {
          const val = parseBtgNumber(raw);
          if (!isNaN(val)) {
            tokens.push({ raw, value: val, isDash: false, isPct: raw.endsWith('%') });
          }
        }
      }
      return tokens;
    }

    function normalizeShortDate(dStr) {
      if (!dStr) return '';
      const m = String(dStr).match(/^(\d{2})\/(\d{2})\/(\d{2,4})$/);
      if (!m) return dStr;
      const yy = m[3].length === 4 ? m[3].slice(2) : m[3];
      return `${m[1]}/${m[2]}/${yy}`;
    }

    async function extractPdfLines(pdf) {
      const allLines = [];
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const rows = [];
        for (const item of content.items) {
          if (!item.str || !item.str.replace(/\s+/g, '')) continue;
          const x = item.transform[4];
          const y = item.transform[5];
          let row = rows.find(r => Math.abs(r.y - y) <= 2.8);
          if (!row) {
            row = { y, items: [] };
            rows.push(row);
          }
          row.items.push({ x, w: item.width || 0, str: item.str });
        }
        rows.sort((a, b) => b.y - a.y);
        for (const row of rows) {
          row.items.sort((a, b) => a.x - b.x);
          let lineRaw = '';
          for (let i = 0; i < row.items.length; i++) {
            const cur = row.items[i];
            if (i > 0) {
              const prev = row.items[i - 1];
              const gap = cur.x - (prev.x + prev.w);
              lineRaw += gap > 1.5 ? ' ' : '';
            }
            lineRaw += cur.str;
          }
          const fixed = fixBtgText(lineRaw);
          if (fixed) {
            allLines.push({ page: p, text: fixed, norm: normalizeText(fixed), raw: lineRaw });
          }
        }
      }
      return allLines;
    }

    async function parseBtgInvestmentPdf(arrayBuffer, fileName) {
      if (!window.pdfjsLib) {
        throw new Error('Biblioteca PDF.js não carregada. Verifique sua conexão.');
      }
      const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
      const lines = await extractPdfLines(pdf);

      // 1. Detect reference month from "Período de DD/MM/AA a DD/MM/AA"
      let refMonth = null;
      const firstPagesText = lines.filter(l => l.page <= 3).map(l => l.text).join(' ');
      const periodMatch = firstPagesText.match(/Per[íi]odo\s+de\s+\d{2}\/\d{2}\/\d{2,4}\s+[aà]\s+(\d{2})\/(\d{2})\/(\d{2,4})/i);
      if (periodMatch) {
        const mm = periodMatch[2];
        const yy = periodMatch[3].length === 2 ? '20' + periodMatch[3] : periodMatch[3];
        refMonth = `${yy}-${mm}`;
      }
      if (!refMonth) {
        const fn1 = fileName.match(/(20\d{2})[-_](\d{2})/);
        const fn2 = fileName.match(/(\d{2})[-_](20\d{2})/);
        if (fn1) refMonth = `${fn1[1]}-${fn1[2]}`;
        else if (fn2) refMonth = `${fn2[2]}-${fn2[1]}`;
        else refMonth = extractPtMonthYear(firstPagesText) || new Date().toISOString().slice(0, 7);
      }

      // 2. Walk sections
      let section = 'intro';
      let rfSubtype = 'Renda Fixa';
      const summary = {
        grossTotal: null,
        netTotal: null,
        prevGrossTotal: null,
        prevNetTotal: null,
        byMarket: {}
      };
      const fundos = [];
      const fundReturns = []; // { name, cnpj, monthReturnPct }
      const rendaFixa = [];
      const rfDebugLines = [];
      const rendaVariavel = [];
      let contaCorrenteVal = null;
      let valoresTransitoVal = null;
      const detectedFlows = [];

      let pendingFund = null;
      let prevTextLine = '';

      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const txt = line.text;
        const norm = line.norm;

        // --- Section Header Detection (flexible for BTG PDF encoding) ---
        if (/SUMARIO/.test(norm) && txt.length < 40) {
          section = 'summary';
          pendingFund = null;
          continue;
        }
        if (/FUNDO(?:S)?\s+DE\s+INVESTIMENTO\s*[-–]\s*POSICAO/.test(norm)) {
          if (/DETALH|CAUTEL|NOTA|APLICAC|HISTORIC|RESGAT/.test(norm)) {
            section = 'ignore';
          } else {
            section = 'fundos_pos';
          }
          pendingFund = null;
          continue;
        }
        if (/FUNDO(?:S)?\s+DE\s+INVESTIMENTO\s*[-–]\s*RENTABILIDADE/.test(norm)) {
          section = 'fundos_rent';
          pendingFund = null;
          continue;
        }
        if (/FUNDO(?:S)?\s+DE\s+INVESTIMENTO\s*[-–]\s*MOVIMENTACAO/.test(norm)) {
          section = 'ignore';
          pendingFund = null;
          continue;
        }
        if (/RENDA\s+FIXA\s*[-–]/.test(norm)) {
          if (!/POSICAO/.test(norm) || /DETALH|CAUTEL|VENCID|LIQUIDAD|RESGAT|APLICAC|OPERAC|MOVIMENT|PROVENT|RENTABIL|EVENTO|FLUXO|CRONOGRAMA|EXTRATO|CUPOM|AMORTIZ/.test(norm)) {
            section = 'ignore';
            pendingFund = null;
            continue;
          }
          section = 'rf_pos';
          if (/CDB/.test(norm)) rfSubtype = 'CDB';
          else if (/DEBENTURE/.test(norm)) rfSubtype = 'Debênture';
          else if (/TESOURO/.test(norm)) rfSubtype = 'Tesouro Direto';
          else if (/LCI|LCA/.test(norm)) rfSubtype = 'LCI/LCA';
          else if (/CRI|CRA/.test(norm)) rfSubtype = 'CRI/CRA';
          else rfSubtype = 'Renda Fixa';
          pendingFund = null;
          continue;
        }
        if (/RENDA\s+VARIAVEL\s*[-–]/.test(norm)) {
          if (!/POSICAO/.test(norm) || /DETALH|MOVIMENT|PROVENT|ALUGUEL|EVENTO|GARANTIA|OPERAC/.test(norm)) {
            section = 'ignore';
            pendingFund = null;
            continue;
          }
          section = 'rv_pos';
          pendingFund = null;
          continue;
        }
        if (/CONTA\s+CORRENTE\s*[-–]\s*POSICAO/.test(norm)) {
          section = 'cc_pos';
          pendingFund = null;
          continue;
        }
        if (/CONTA\s+CORRENTE\s*[-–]\s*MOVIMENTACAO/.test(norm)) {
          section = 'cc_mov';
          pendingFund = null;
          continue;
        }
        if (/VALORES\s+EM\s+TRANSITO\s*[-–]/.test(norm)) {
          section = /MOVIMENTACAO/.test(norm) ? 'ignore' : 'transito_pos';
          pendingFund = null;
          continue;
        }
        if (/^(NOTAS\s+EXPLICATIVAS|INFORMACOES\s+IMPORTANTES|RENTABILIDADE\s+CONSOLIDADA|EXTRATO\s+CONSOLIDADO\s+DE\s+RENTABILIDADE|COMPOSICAO\s+DA\s+CARTEIRA|DERIVATIVOS|PREVIDENCIA\s*[-–])/.test(norm)) {
          section = 'ignore';
          pendingFund = null;
          continue;
        }

        // Skip repeating PDF page headers / footers
        if (/^(PAGINA\s+\d+|EXTRATO\s+DA\s+CONTA\s+INVESTIMENTO|BTG\s+PACTUAL|PERIODO\s+DE\s+\d|CONTA:|ASSESSOR|CNPJ:\s*30\.306\.294)/.test(norm)) {
          continue;
        }

        // --- SECTION: SUMÁRIO (usually page 3) ---
        if (section === 'summary' || (line.page === 3 && /(FUNDOS DE INVESTIMENTO|RENDA FIXA|RENDA VARIAVEL|VALORES EM TRANSITO|CONTA CORRENTE|^TOTAL\b)/.test(norm))) {
          const marketMatch = norm.match(/^(FUNDOS DE INVESTIMENTO|RENDA FIXA|RENDA VARIAVEL|VALORES EM TRANSITO|CONTA CORRENTE|TOTAL)\b/);
          if (marketMatch) {
            // Keep dash ('-') tokens as 0 so a previous-month balance followed by '-' doesn't shift into current month!
            const nums = extractBtgNumTokens(txt).filter(t => !t.isPct).map(t => t.value);
            if (nums.length >= 2) {
              const key = marketMatch[1];
              let prevGross = null, prevNet = null, gross = null, net = null;
              if (nums.length >= 4) {
                // BTG Sumário standard order: Saldo Bruto Ant, Saldo Liq Ant, Saldo Bruto Atual, Saldo Liq Atual
                // Or Saldo Bruto Ant, Saldo Bruto Atual, Saldo Liq Ant, Saldo Liq Atual — verify via Gross >= Net
                const [a, b, c, d] = nums.slice(-4);
                if (a >= b * 0.99 && c >= d * 0.99 && Math.abs(a - b) <= Math.max(a, 1) * 0.35 && Math.abs(c - d) <= Math.max(c, 1) * 0.35) {
                  prevGross = a; prevNet = b; gross = c; net = d;
                } else {
                  prevGross = a; gross = b; prevNet = c; net = d;
                }
              } else {
                gross = nums[0];
                net = nums[1];
              }
              summary.byMarket[key] = { prevGross, prevNet, gross, net };
              if (key === 'TOTAL') {
                summary.prevGrossTotal = prevGross;
                summary.prevNetTotal = prevNet;
                summary.grossTotal = gross;
                summary.netTotal = net;
              }
            }
          }
          continue;
        }

        // --- SECTION: FUNDOS DE INVESTIMENTO - POSIÇÃO ---
        if (section === 'fundos_pos') {
          if (/(DETALHAMENTO|CAUTELA|POSICAO\s+POR\s+APLICACAO|NOTAS\s+DE\s+APLICACAO)/.test(norm)) {
            section = 'ignore';
            pendingFund = null;
            prevTextLine = '';
            continue;
          }
          if (/^(TOTAL|SUBTOTAL|PORTFOLIO DE FUNDOS|DATA\s+REF|SALDO\s+LIQUIDO|COTACAO)/.test(norm)) {
            pendingFund = null;
            prevTextLine = '';
            continue;
          }

          const cnpjMatch = txt.match(/CNPJ\s*:?\s*(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/i) || txt.match(/(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/);
          if (cnpjMatch) {
            const cnpj = cnpjMatch[1];
            // Ignore BTG Pactual institutional footer CNPJ
            if (cnpj === '30.306.294/0001-45') {
              continue;
            }
            // Skip duplicate CNPJ (e.g. cautela / detailed breakdown rows for a fund already read from Portfólio de fundos)
            if (fundos.some(f => f.id === `BTG::FUNDOS::${cnpj}`)) {
              pendingFund = null;
              prevTextLine = '';
              continue;
            }
            let fundName = txt.slice(0, cnpjMatch.index).replace(/[-–:|]+$/, '').trim();
            if (fundName.length < 4 && prevTextLine && !/\d{2}\/\d{2}\/\d{2,4}/.test(prevTextLine)) {
              fundName = `${prevTextLine} ${fundName}`.trim();
            }
            if (!fundName) fundName = `Fundo ${cnpj}`;
            pendingFund = { name: fundName, cnpj };

            // Check if numbers also appeared on the same line after CNPJ
            const afterCnpj = txt.slice(cnpjMatch.index + cnpjMatch[0].length);
            const sameLineDate = afterCnpj.match(/\b(\d{2}\/\d{2}\/\d{2,4})\b/);
            if (sameLineDate) {
              const tail = afterCnpj.slice(sameLineDate.index + sameLineDate[0].length);
              const parsed = parseBtgFundNumbers(tail, pendingFund);
              if (parsed && !fundos.some(f => f.id === parsed.id)) {
                fundos.push(parsed);
                pendingFund = null;
              }
            }
            prevTextLine = '';
            continue;
          }

          if (pendingFund) {
            const dateMatch = txt.match(/\b(\d{2}\/\d{2}\/\d{2,4})\b/);
            if (dateMatch) {
              const tail = txt.slice(dateMatch.index + dateMatch[0].length);
              const parsed = parseBtgFundNumbers(tail, pendingFund);
              if (parsed && !fundos.some(f => f.id === parsed.id)) {
                fundos.push(parsed);
                pendingFund = null;
              }
              prevTextLine = '';
              continue;
            }
          }
          prevTextLine = txt;
          continue;
        }

        // --- SECTION: FUNDOS DE INVESTIMENTO - RENTABILIDADE ---
        if (section === 'fundos_rent') {
          if (/^(TOTAL|SUBTOTAL|FUNDO\s+MES|PORTFOLIO|RENTABILIDADE|CNPJ\s+MES)/.test(norm)) continue;
          const cnpjMatch = txt.match(/(\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2})/);
          const pctMatches = [...txt.matchAll(/(-?\d{1,3},\d{2})\s*%?/g)].map(m => parseBtgNumber(m[1]));
          if (pctMatches.length >= 1) {
            const namePart = txt.replace(/CNPJ\s*:?\s*\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/i, '')
              .replace(/-?\d{1,3},\d{2}\s*%?/g, '')
              .replace(/\b\d{2}\/\d{2}\/\d{2,4}\b/g, '')
              .replace(/\s+/g, ' ').trim();
            if (namePart.length >= 3 || cnpjMatch) {
              fundReturns.push({
                cnpj: cnpjMatch ? cnpjMatch[1] : null,
                name: namePart,
                monthReturnPct: pctMatches[0]
              });
            }
          }
          continue;
        }

        // --- SECTION: RENDA FIXA - POSIÇÃO ---
        if (section === 'rf_pos') {
          rfDebugLines.push(`[P${line.page} | ${rfSubtype}] ${txt}`);
          // Stop if entering a detailed/non-consolidated sub-table inside Renda Fixa
          if (/(DETALHAMENTO|CAUTELA|CRONOGRAMA|FLUXO\s+DE\s+PAGAMENTO|OPERACOES\s+NO\s+MES|APLICACOES\s+REALIZADAS|TITULOS\s+VENCIDOS)/.test(norm)) {
            section = 'ignore';
            prevTextLine = '';
            continue;
          }
          // Track sub-headers inside Renda Fixa
          if (/^(CDB|DEBENTURE|TESOURO\s+DIRETO|LCI|LCA|CRI|CRA)\b/.test(norm) && !/\d{2}\/\d{2}\/\d{2,4}/.test(txt)) {
            rfSubtype = txt;
            prevTextLine = '';
            continue;
          }
          if (/^(TOTAL|SUBTOTAL|EMISSOR|ATIVO|CODIGO|VENCIMENTO|INDEXADOR|TAXA)|TOTAL\s+(DE|DA|DO|CDB|DEB|TESOURO|LCI|LCA|CRI|CRA|RENDA|GERAL|POSICAO)/.test(norm)) {
            prevTextLine = '';
            continue;
          }

          const dates = [...txt.matchAll(/\b(\d{2}\/\d{2}\/\d{2,4})\b/g)];
          const decNums = [...txt.matchAll(/(?<![A-Za-z0-9/.-])-?\d{1,3}(?:\.\d{3})*,\d+/g)];
          if (dates.length >= 1 && decNums.length >= 2) {
            // Pick the chronologically latest date on the row as maturity (Vencimento)
            let matMatch = dates[dates.length - 1];
            let bestIso = '';
            for (const dm of dates) {
              const iso = parseExcelDate(dm[1]) || '';
              if (iso > bestIso) {
                bestIso = iso;
                matMatch = dm;
              }
            }
            const maturity = normalizeShortDate(matMatch[1]);
            const beforeDate = txt.slice(0, dates[0].index).trim();
            const lastDateEnd = dates[dates.length - 1].index + dates[dates.length - 1][0].length;
            let afterDate = txt.slice(lastDateEnd).trim();

            // Extract rate (Taxa) if present right after date(s)
            let rate = '';
            const rateRx = /^((?:IPCA|CDI|IGP-?M|SELIC|PRE|PRÉ)\s*[+\-]?\s*[\d.,]+%?(?:\s*(?:DO\s+)?CDI|\s*a\.?a\.?)?|[\d.,]+%\s*(?:DO\s+)?(?:CDI|a\.?a\.?)|[\d.,]+%)/i;
            const rateMatch = afterDate.match(rateRx);
            if (rateMatch) {
              rate = rateMatch[1].trim();
              afterDate = afterDate.slice(rateMatch[0].length).trim();
            }

            // Combine prefix with previous line if issuer/code wrapped
            const prefix = (beforeDate.length < 6 && prevTextLine && !/\d{2}\/\d{2}\/\d{2,4}/.test(prevTextLine))
              ? `${prevTextLine} ${beforeDate}`.trim()
              : beforeDate;

            // Detect asset code
            const codeMatch = prefix.match(/\b((?:CDB|DEB|LCI|LCA|CRI|CRA)-[A-Z0-9]+|NTNB-P|NTN-B|NTNB|NTN-F|LTN|LFT|[A-Z]{3,5}\d{2,}[A-Z0-9]*)\b/i);
            const rawCode = codeMatch ? codeMatch[1].toUpperCase() : (prefix.split(/\s+/).slice(-1)[0] || rfSubtype).toUpperCase();
            const cleanCode = rawCode.replace(/^(CDB|DEB|LCI|LCA|CRI|CRA)-/, '');

            // Extract numeric columns after maturity/rate
            const toks = extractBtgNumTokens(afterDate).filter(t => !t.isPct);
            if (toks.length >= 2) {
              const vals = toks.map(t => t.value);
              let quantity = 1, price = 0, grossValue = 0, ir = 0, iof = 0, netValue = 0;

              // Smart alignment: search from right for (gross, ir, iof, net) satisfying gross - ir - iof ~= net
              let matchedQuad = false;
              for (let k = vals.length - 4; k >= 0; k--) {
                const g = vals[k], taxIr = vals[k + 1], taxIof = vals[k + 2], n = vals[k + 3];
                if (g > 0 && n > 0 && taxIr >= 0 && taxIof >= 0 && n <= g + 0.05 && Math.abs((g - taxIr - taxIof) - n) <= Math.max(1, g * 0.005)) {
                  grossValue = g; ir = taxIr; iof = taxIof; netValue = n;
                  if (k >= 2) { quantity = vals[k - 2]; price = vals[k - 1]; }
                  else if (k === 1) { price = vals[0]; }
                  matchedQuad = true;
                  break;
                }
              }

              if (!matchedQuad) {
                if (vals.length >= 6) {
                  [quantity, price, grossValue, ir, iof, netValue] = vals.slice(-6);
                } else if (vals.length === 5) {
                  [quantity, price, grossValue, ir, netValue] = vals;
                } else if (vals.length === 4) {
                  [quantity, price, grossValue, netValue] = vals;
                  ir = Math.max(0, grossValue - netValue);
                } else {
                  grossValue = vals[vals.length - 2];
                  netValue = vals[vals.length - 1];
                  ir = Math.max(0, grossValue - netValue);
                  price = grossValue;
                }
              }

              // Sanity check: if netValue is 0 while grossValue > 0 and ir/iof are 0, fix
              if (netValue === 0 && grossValue > 0 && ir === 0 && iof === 0) netValue = grossValue;

              const displayName = prefix
                ? `${prefix}${maturity ? ' — Venc. ' + maturity : ''}`
                : `${rfSubtype} ${rawCode} (${maturity})`;

              const assetId = `BTG::RF::${cleanCode}::${maturity}`;
              if (!rendaFixa.some(a => a.id === assetId) && (grossValue > 0 || netValue > 0)) {
                rendaFixa.push({
                  id: assetId,
                  broker: 'BTG',
                  assetClass: 'Renda Fixa',
                  name: displayName,
                  code: `${rawCode} ${maturity}`.trim(),
                  maturity,
                  rate,
                  quantity,
                  price,
                  grossValue,
                  ir,
                  iof,
                  netValue,
                  prevNetValue: null,
                  nominalVariation: null,
                  monthReturnPct: null,
                  manualFlow: 0
                });
              }
            }
            prevTextLine = '';
            continue;
          }
          if (!/^\d/.test(txt) && txt.length >= 3) prevTextLine = txt;
          continue;
        }

        // --- SECTION: RENDA VARIÁVEL - POSIÇÃO ---
        if (section === 'rv_pos') {
          if (/^(TOTAL|SUBTOTAL|CODIGO|ATIVO|QTDE|PRECO|ETF|ACOES|FIIS|BDRS)$/.test(norm)) continue;
          const tickerMatch = txt.match(/\b([A-Z]{4}\d{1,2}[A-Z]?)\b/);
          if (tickerMatch) {
            const ticker = tickerMatch[1].toUpperCase();
            const afterTicker = txt.slice(tickerMatch.index + tickerMatch[0].length);
            const toks = extractBtgNumTokens(afterTicker).filter(t => !t.isPct && !t.isDash);
            if (toks.length >= 2) {
              const vals = toks.map(t => t.value);
              const grossValue = vals[vals.length - 1];
              let quantity = vals[0];
              let price = vals.length >= 3 ? vals[1] : (quantity > 0 ? grossValue / quantity : grossValue);
              let avgPrice = vals.length >= 4 ? vals[2] : price;

              // Cross-check which price * quantity ~= grossValue (handles Close vs Avg column order)
              if (vals.length >= 4 && quantity > 0) {
                const err1 = Math.abs(quantity * vals[1] - grossValue);
                const err2 = Math.abs(quantity * vals[2] - grossValue);
                if (err2 < err1) {
                  price = vals[2];
                  avgPrice = vals[1];
                }
              }

              // Extract descriptive name between ticker and first number
              const firstNumIdx = afterTicker.search(/-?\d/);
              const descPart = firstNumIdx > 0 ? afterTicker.slice(0, firstNumIdx).trim() : '';
              const assetName = descPart && descPart.length >= 2 ? `${ticker} — ${descPart}` : ticker;
              const assetId = `BTG::RV::${ticker}`;

              if (!rendaVariavel.some(a => a.id === assetId) && grossValue > 0) {
                rendaVariavel.push({
                  id: assetId,
                  broker: 'BTG',
                  assetClass: 'Renda Variável',
                  name: assetName,
                  code: ticker,
                  quantity,
                  price,
                  avgPrice,
                  grossValue,
                  ir: 0,
                  iof: 0,
                  netValue: grossValue,
                  prevNetValue: null,
                  nominalVariation: null,
                  monthReturnPct: null,
                  manualFlow: 0
                });
              }
            }
          }
          continue;
        }

        // --- SECTION: CONTA CORRENTE - POSIÇÃO ---
        if (section === 'cc_pos') {
          if (/LIMITE|CHEQUE|MARGEM|GARANTIA|ANTERIOR/.test(norm)) continue;
          if (/VALOR\s+FINANCEIRO|SALDO|^TOTAL\b/.test(norm) || (contaCorrenteVal === null && /\d+,\d{2}/.test(txt))) {
            const toks = extractBtgNumTokens(txt).filter(t => !t.isPct && !t.isDash);
            if (toks.length >= 1 && contaCorrenteVal === null) {
              contaCorrenteVal = toks[toks.length - 1].value;
            }
          }
          continue;
        }

        // --- SECTION: VALORES EM TRÂNSITO - POSIÇÃO ---
        if (section === 'transito_pos') {
          if (/^TOTAL\b|VALOR\s+FINANCEIRO|SALDO/.test(norm)) {
            const toks = extractBtgNumTokens(txt).filter(t => !t.isPct && !t.isDash);
            if (toks.length >= 1) {
              valoresTransitoVal = toks[toks.length - 1].value;
            }
          }
          continue;
        }

        // --- SECTION: CONTA CORRENTE - MOVIMENTAÇÃO (Fluxo Externo) ---
        if (section === 'cc_mov') {
          const dateMatch = txt.match(/\b(\d{2}\/\d{2}\/\d{2,4})\b/);
          if (!dateMatch) continue;
          const isExternal = /\b(CIP|TED|PIX|DOC)\b|DEBITO\s+EM\s+C\/C|CREDITO\s+EM\s+C\/C|DEPOSITO|RETIRADA|TRANSFERENCIA/.test(norm);
          const isInternalTrade = /LIQ\.?\s*BOLSA|MARGEM|GARANTIA|CBLC|BMF|AJUSTE\s+DIARIO|COMPRA|VENDA|APLICACAO|RESGATE|DIVIDEND|JCP|JUROS|RENDIMENTO|CUPOM|AMORTIZ|LIQUIDACAO|CORRETAGEM|EMOLUMENT|TAXA|IOF|IRRF|SALDO\s+ANTERIOR|SALDO\s+FINAL/.test(norm);
          if (isExternal && !isInternalTrade) {
            const afterDate = txt.slice(dateMatch.index + dateMatch[0].length);
            const toks = extractBtgNumTokens(afterDate).filter(t => !t.isPct && !t.isDash);
            if (toks.length >= 1) {
              // On BTG CC Movimentação: columns are usually Data | Histórico | Valor | Saldo
              // If 2 numbers on line (Valor + Saldo), the first is the movement amount
              const rawTok = toks.length >= 2 ? toks[0] : toks[toks.length - 1];
              let amount = rawTok.value;
              const hasExplicitMinus = String(rawTok.raw || '').trim().startsWith('-');
              if (!hasExplicitMinus) {
                const isDebitWord = /DEBITO|SAIDA|RETIRADA|ENVIO|PAGAMENTO/.test(norm);
                const isCreditWord = /CREDITO|ENTRADA|DEPOSITO|RECEBIMENTO/.test(norm);
                if (isDebitWord && !isCreditWord && amount > 0) amount = -amount;
              }

              const descClean = afterDate.replace(/-?\d{1,3}(?:\.\d{3})*,\d+/g, '').replace(/\s+/g, ' ').trim();
              detectedFlows.push({
                date: dateMatch[1],
                description: descClean || txt,
                amount
              });
            }
          }
          continue;
        }
      }

      // 3. Merge Fundos Rentabilidade (monthReturnPct) into parsed fundos
      for (const fr of fundReturns) {
        let target = null;
        if (fr.cnpj) {
          target = fundos.find(f => f.code === fr.cnpj);
        }
        if (!target && fr.name) {
          const normFr = normalizeText(fr.name);
          target = fundos.find(f => {
            const normF = normalizeText(f.name);
            return normF.includes(normFr) || normFr.includes(normF);
          });
          if (!target) {
            const words = normFr.split(/\s+/).filter(w => w.length >= 4);
            let bestScore = 0;
            for (const f of fundos) {
              const normF = normalizeText(f.name);
              const score = words.filter(w => normF.includes(w)).length;
              if (score > bestScore && score >= Math.min(2, words.length)) {
                bestScore = score;
                target = f;
              }
            }
          }
        }
        if (target && target.monthReturnPct === null) {
          target.monthReturnPct = fr.monthReturnPct;
        }
      }

      // 4. Assemble all assets
      const assets = [...fundos, ...rendaFixa, ...rendaVariavel];

      // Add Conta Corrente asset (trust Sumário when present so previous-month or limit lines never override 0,00)
      if (summary.byMarket['CONTA CORRENTE']) {
        const sumCc = summary.byMarket['CONTA CORRENTE'].net ?? summary.byMarket['CONTA CORRENTE'].gross ?? null;
        if (sumCc !== null) contaCorrenteVal = sumCc;
      }
      if (contaCorrenteVal !== null && Math.abs(contaCorrenteVal) > 0) {
        assets.push({
          id: 'BTG::CC::SALDO',
          broker: 'BTG',
          assetClass: 'Conta Corrente',
          name: 'Conta Corrente BTG Pactual',
          code: 'CC-BTG',
          quantity: 1,
          price: contaCorrenteVal,
          grossValue: contaCorrenteVal,
          ir: 0,
          iof: 0,
          netValue: contaCorrenteVal,
          prevNetValue: summary.byMarket['CONTA CORRENTE'] ? summary.byMarket['CONTA CORRENTE'].prevNet : null,
          nominalVariation: null,
          monthReturnPct: null,
          manualFlow: 0
        });
      }

      // Add Valores em Trânsito asset (prefer Sumário or transito_pos)
      if (summary.byMarket['VALORES EM TRANSITO']) {
        const sumTr = summary.byMarket['VALORES EM TRANSITO'].net ?? summary.byMarket['VALORES EM TRANSITO'].gross ?? null;
        if (sumTr !== null) valoresTransitoVal = sumTr;
      }
      if (valoresTransitoVal !== null && Math.abs(valoresTransitoVal) > 0) {
        assets.push({
          id: 'BTG::TRANSITO::SALDO',
          broker: 'BTG',
          assetClass: 'Valores em Trânsito',
          name: 'Valores em Trânsito BTG Pactual',
          code: 'TRANSITO-BTG',
          quantity: 1,
          price: valoresTransitoVal,
          grossValue: valoresTransitoVal,
          ir: 0,
          iof: 0,
          netValue: valoresTransitoVal,
          prevNetValue: summary.byMarket['VALORES EM TRANSITO'] ? summary.byMarket['VALORES EM TRANSITO'].prevNet : null,
          nominalVariation: null,
          monthReturnPct: null,
          manualFlow: 0
        });
      }

      const calcGrossTotal = assets.reduce((s, a) => s + (a.grossValue || 0), 0);
      const calcNetTotal = assets.reduce((s, a) => s + (a.netValue || 0), 0);
      const netFlow = detectedFlows.reduce((s, f) => s + f.amount, 0);

      // Fill summary totals from calculated if PDF summary wasn't found
      if (summary.grossTotal === null) summary.grossTotal = calcGrossTotal;
      if (summary.netTotal === null) summary.netTotal = calcNetTotal;

      return {
        fileName,
        broker: 'BTG',
        month: refMonth,
        summary,
        calcGrossTotal,
        calcNetTotal,
        netFlow: Number(netFlow.toFixed(2)),
        detectedFlows,
        rfDebugLines,
        assets
      };
    }

    function parseBtgFundNumbers(tailStr, fundInfo) {
      const toks = extractBtgNumTokens(tailStr).filter(t => !t.isPct);
      if (toks.length < 4) return null;

      let prevNetValue = null, quantity = 0, price = 0, grossValue = 0, ir = 0, iof = 0, netValue = 0, nominalVariation = null;
      if (toks.length >= 8) {
        const vals = toks.slice(0, 8).map(t => t.value);
        [prevNetValue, quantity, price, grossValue, ir, iof, netValue, nominalVariation] = vals;
      } else if (toks.length === 7) {
        const vals = toks.map(t => t.value);
        [prevNetValue, quantity, price, grossValue, ir, iof, netValue] = vals;
      } else if (toks.length === 6) {
        const vals = toks.map(t => t.value);
        [quantity, price, grossValue, ir, iof, netValue] = vals;
      } else {
        grossValue = toks[toks.length - 2].value;
        netValue = toks[toks.length - 1].value;
        quantity = toks[0].value;
        price = toks[1].value;
      }

      if (grossValue === 0 && netValue === 0) return null;
      return {
        id: `BTG::FUNDOS::${fundInfo.cnpj}`,
        broker: 'BTG',
        assetClass: resolveBtgFundAssetClass(fundInfo.name, fundInfo.cnpj),
        name: fundInfo.name,
        code: fundInfo.cnpj,
        quantity,
        price,
        grossValue,
        ir,
        iof,
        netValue,
        prevNetValue,
        nominalVariation,
        monthReturnPct: null,
        manualFlow: 0
      };
    }

    // --- AVENUE SECURITIES (OFFSHORE / USD) PDF PARSER ---
    function parseAvenuePDF(lines, fileName) {
      const cleanLines = lines.map(l => {
        const rawClean = String(l.raw || l.text || '').replace(/\u0000/g, '').replace(/\s+/g, ' ').trim();
        return { page: l.page, text: rawClean, norm: normalizeText(rawClean) };
      }).filter(l => l.text);

      // 1. Reference month: "Month DD, YYYY - Month DD, YYYY"
      let refMonth = null;
      const headText = cleanLines.filter(l => l.page <= 2).map(l => l.text).join(' ');
      const rangeRx = /(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+(\d{4})\s*[-–to]+\s*(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+(\d{4})/i;
      const rangeM = headText.match(rangeRx);
      if (rangeM) {
        const mm = EN_MONTHS[rangeM[3].toLowerCase()];
        if (mm) refMonth = `${rangeM[4]}-${mm}`;
      }
      if (!refMonth) {
        const singleM = headText.match(/(January|February|March|April|May|June|July|August|September|October|November|December)\s+\d{1,2},?\s+(\d{4})/i);
        if (singleM) {
          const mm = EN_MONTHS[singleM[1].toLowerCase()];
          if (mm) refMonth = `${singleM[2]}-${mm}`;
        }
      }
      if (!refMonth) {
        const fn1 = fileName.match(/(20\d{2})[-_](\d{2})/);
        if (fn1) refMonth = `${fn1[1]}-${fn1[2]}`;
        else refMonth = new Date().toISOString().slice(0, 7);
      }

      const extractUsDollars = (str) => {
        const out = [];
        const rx = /(?:^|\s)(\(?-?\$?\s*\d{1,3}(?:,\d{3})*\.\d{2}\)?)(?=\s|$)/g;
        let m;
        while ((m = rx.exec(str)) !== null) {
          const v = parseUsNumber(m[1]);
          if (!isNaN(v)) out.push(v);
        }
        return out;
      };

      // 2. Page 1 Summary & Page 2-4 sections
      let cashOpening = null, cashClosing = null;
      let secOpening = null, secClosing = null;
      let eqHoldOpening = null, eqHoldClosing = null;
      let taxableDividendsUsd = null, nonResidentTaxUsd = null;
      let totalPricedPortfolioUsd = null;
      let page2CashUsd = null;
      let page4CashUsd = null;

      const equities = [];
      const dividendsList = [];
      const detectedFlows = [];

      let inEquities = false;
      let inActivity = false;
      let inCashPage = false;
      let pendingDescLines = [];

      // Anchor regex: [TICKER] [C|M] [QTY] [$? PRICE] [$? MARKET_VAL] [$? LAST_PERIOD | --] [%_CHANGE | --]
      const equityAnchorRx = /\b([A-Z]{1,5}(?:\.[A-Z]{1,2})?)\s+([CM])\s+([\d,]+(?:\.\d+)?)\s+\$?\s*([\d,]+(?:\.\d+)?)\s+\$?\s*([\d,]+(?:\.\d+)?)\s+((?:--|-|N\/A|\$?\s*[\d,]+(?:\.\d+)?))\s+((?:--|-|N\/A|[+\-]?\s*\d+(?:\.\d+)?))\s*%?/;

      for (let i = 0; i < cleanLines.length; i++) {
        const l = cleanLines[i];
        const txt = l.text;
        const norm = l.norm;

        // --- Page 1 Summary extraction ---
        if (l.page === 1) {
          if (/TOTAL\s+CASH\s*&\s*CASH\s+EQUIVALENTS/.test(norm)) {
            const nums = extractUsDollars(txt);
            if (nums.length >= 2) { cashOpening = nums[0]; cashClosing = nums[1]; }
            else if (nums.length === 1) { cashClosing = nums[0]; }
          } else if (/^(SECURITIES|TOTAL\s+SECURITIES|PRICED\s+PORTFOLIO)\b/.test(norm)) {
            const nums = extractUsDollars(txt);
            if (nums.length >= 2) { secOpening = nums[0]; secClosing = nums[1]; }
            else if (nums.length === 1) { secClosing = nums[0]; }
          } else if (/TOTAL\s+EQUITY\s+HOLDINGS/.test(norm)) {
            const nums = extractUsDollars(txt);
            if (nums.length >= 2) { eqHoldOpening = nums[0]; eqHoldClosing = nums[1]; }
            else if (nums.length === 1) { eqHoldClosing = nums[0]; }
          } else if (/TAXABLE\s+DIVIDENDS/.test(norm)) {
            const nums = extractUsDollars(txt);
            if (nums.length >= 1) taxableDividendsUsd = nums[0];
          } else if (/NON-?RESIDENT\s+TAX\s+PAID/.test(norm)) {
            const nums = extractUsDollars(txt);
            if (nums.length >= 1) nonResidentTaxUsd = Math.abs(nums[0]);
          }
        }

        // --- Global Portfolio Summary / Total Priced Portfolio & Cash totals ---
        if (/TOTAL\s+PRICED\s+PORTFOLIO/.test(norm)) {
          const nums = extractUsDollars(txt);
          if (nums.length >= 1) totalPricedPortfolioUsd = nums[0];
          inEquities = false;
          pendingDescLines = [];
          continue;
        }
        if (/^TOTAL\s+CASH\b/.test(norm) && !/EQUIVALENTS/.test(norm)) {
          const nums = extractUsDollars(txt);
          if (nums.length >= 1) page2CashUsd = nums[0];
          continue;
        }

        // --- Section switches ---
        if (/EQUITIES\s*\/\s*OPTIONS/.test(norm)) {
          inEquities = true;
          inActivity = false;
          inCashPage = false;
          pendingDescLines = [];
          continue;
        }
        if (/TOTAL\s+EQUITIES/.test(norm)) {
          inEquities = false;
          pendingDescLines = [];
          continue;
        }
        if (/ACCOUNT\s+ACTIVITY/.test(norm) && txt.length < 40) {
          inEquities = false;
          inActivity = true;
          inCashPage = false;
          pendingDescLines = [];
          continue;
        }
        if (/CASH\s*&\s*CASH\s+EQUIVALENTS/.test(norm) && l.page >= 3 && txt.length < 50) {
          inEquities = false;
          inActivity = false;
          inCashPage = true;
          continue;
        }
        if (/^(IMPORTANT\s+DISCLOSURES|GLOSSARY|TERMS\s+AND\s+CONDITIONS|FEE\s+SCHEDULE|MARGIN\s+DISCLOSURE)/.test(norm)) {
          inEquities = false;
          inActivity = false;
          inCashPage = false;
          continue;
        }

        // --- Section: EQUITIES / OPTIONS ---
        if (inEquities) {
          if (/^(DESCRIPTION|SYMBOL|ACCOUNT\s+TYPE|QUANTITY|PRICE|MARKET\s+VALUE|LAST\s+PERIOD|EST\.?\s+ANNUAL|PORTFOLIO\s+SUMMARY|PAGE\s+\d+|AVENUE\s+ACCOUNT|STATEMENT\s+PERIOD|AS\s+OF)/.test(norm)) {
            pendingDescLines = [];
            continue;
          }

          const m = txt.match(equityAnchorRx);
          if (m) {
            const ticker = m[1].toUpperCase();
            const qty = parseUsNumber(m[3]);
            const priceUsd = parseUsNumber(m[4]);
            const marketValUsd = parseUsNumber(m[5]);
            const prevValUsd = parseUsNumber(m[6]);
            const pctChange = parseUsNumber(m[7]);

            const beforeTicker = txt.slice(0, m.index).trim();
            const tickerNoDot = ticker.replace(/\./g, '');
            const descTokens = [...pendingDescLines, beforeTicker]
              .map(s => s.trim())
              .filter(s => s && s.toUpperCase() !== ticker && s.toUpperCase() !== tickerNoDot && !/^[A-Z0-9]{9}$/.test(s));
            const cleanDesc = descTokens.join(' ').replace(/\s+/g, ' ').trim();
            const displayName = cleanDesc ? `${ticker} — ${cleanDesc}` : ticker;
            const assetId = `AVENUE::EQUITY::${ticker}`;

            if (!isNaN(marketValUsd) && marketValUsd > 0 && !equities.some(a => a.id === assetId)) {
              equities.push({
                id: assetId,
                broker: 'Avenue',
                assetClass: 'Renda Variável (Offshore)',
                name: displayName,
                code: ticker,
                originalCurrency: 'USD',
                quantity: isNaN(qty) ? 0 : qty,
                originalPrice: isNaN(priceUsd) ? 0 : priceUsd,
                originalGrossValue: marketValUsd,
                originalNetValue: marketValUsd,
                originalPrevValue: isNaN(prevValUsd) ? null : prevValUsd,
                price: 0,
                grossValue: 0,
                ir: 0,
                iof: 0,
                netValue: 0,
                prevNetValue: null,
                nominalVariation: isNaN(prevValUsd) ? null : Number((marketValUsd - prevValUsd).toFixed(2)),
                monthReturnPct: isNaN(pctChange) ? null : pctChange,
                manualFlow: 0
              });
            }
            pendingDescLines = [];
            continue;
          }

          // Accumulate multi-line descriptions (e.g. "Berkshire Hathaway Inc. - Class B", "BRKB")
          if (txt.length >= 2 && !/^\$?\d/.test(txt)) {
            pendingDescLines.push(txt);
            if (pendingDescLines.length > 3) pendingDescLines.shift();
          }
          continue;
        }

        // --- Section: CASH & CASH EQUIVALENTS (Page 4) ---
        if (inCashPage) {
          if (/TOTAL\s+CASH|ENDING\s+BALANCE|CLOSING\s+BALANCE|JP\s*MORGAN|MONEY\s+MARKET|SWEEP/.test(norm)) {
            const nums = extractUsDollars(txt);
            if (nums.length >= 1) page4CashUsd = nums[nums.length - 1];
          }
          continue;
        }

        // --- Section: ACCOUNT ACTIVITY (Page 3) ---
        if (inActivity) {
          const dateM = txt.match(/\b(\d{2}\/\d{2}\/\d{2,4}|\d{4}-\d{2}-\d{2}|(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+\d{1,2})\b/i);
          if (!dateM) continue;
          const nums = extractUsDollars(txt);
          if (!nums.length) continue;
          const amount = nums[nums.length - 1];

          const isDivTax = /RETENCAO\s+IMPOSTOS|NON-?RESIDENT\s+TAX|WITHHOLDING\s+TAX|TAX\s+ON\s+DIVIDEND/.test(norm);
          const isDivCredit = !isDivTax && (/CREDITO\s+DIVIDENDOS|\bDIVIDEND\b|\bDIV\b/.test(norm));
          const tickerM = txt.match(/\b([A-Z]{2,5}(?:\.[A-Z])?)\b/);

          if (isDivCredit) {
            dividendsList.push({
              date: dateM[1],
              ticker: tickerM ? tickerM[1] : '',
              type: 'dividend',
              description: txt,
              amount: Math.abs(amount)
            });
            continue;
          }
          if (isDivTax) {
            dividendsList.push({
              date: dateM[1],
              ticker: tickerM ? tickerM[1] : '',
              type: 'tax',
              description: txt,
              amount: -Math.abs(amount)
            });
            continue;
          }

          const isExtFlow = /\b(DEPOSIT|WIRE|REMESSA|WITHDRAWAL|ACH|CAMBIO|PIX|TED|OUTGOING|INCOMING\s+FUNDS|CLIENT\s+TRANSFER)\b/.test(norm);
          const isInternal = /DIVIDEND|IMPOSTO|TAX|BUY|SELL|PURCHASE|SALE|SWEEP|MONEY\s+MARKET|REINVEST|FEE|INTEREST|RETENCAO|OPENING\s+BALANCE|CLOSING\s+BALANCE/.test(norm);
          if (isExtFlow && !isInternal) {
            let signedAmt = amount;
            if (/WITHDRAWAL|OUTGOING|SAIDA|RETIRADA/.test(norm) && signedAmt > 0) signedAmt = -signedAmt;
            if (/DEPOSIT|INCOMING|REMESSA\s+RECEBIDA|ENTRADA/.test(norm) && signedAmt < 0) signedAmt = Math.abs(signedAmt);
            detectedFlows.push({
              date: dateM[1],
              description: txt,
              amount: signedAmt
            });
          }
          continue;
        }
      }

      // 3. Assemble Cash asset (AVENUE::CASH::USD)
      const finalCashUsd = page2CashUsd ?? cashClosing ?? page4CashUsd ?? 0;
      const assets = [...equities];
      if (finalCashUsd > 0 || (cashOpening && cashOpening > 0)) {
        assets.push({
          id: 'AVENUE::CASH::USD',
          broker: 'Avenue',
          assetClass: 'Caixa (Offshore)',
          name: 'Caixa USD / JP Morgan Money Market',
          code: 'USD',
          originalCurrency: 'USD',
          quantity: 1,
          originalPrice: finalCashUsd,
          originalGrossValue: finalCashUsd,
          originalNetValue: finalCashUsd,
          originalPrevValue: cashOpening,
          price: 0,
          grossValue: 0,
          ir: 0,
          iof: 0,
          netValue: 0,
          prevNetValue: null,
          nominalVariation: cashOpening !== null ? Number((finalCashUsd - cashOpening).toFixed(2)) : null,
          monthReturnPct: null,
          manualFlow: 0
        });
      }

      // 4. Dividends summary (prefer Page 1 summary, fallback to Page 3 activity sum)
      const actDivGross = dividendsList.filter(d => d.type === 'dividend').reduce((s, d) => s + d.amount, 0);
      const actDivTax = Math.abs(dividendsList.filter(d => d.type === 'tax').reduce((s, d) => s + d.amount, 0));
      const divGrossUsd = taxableDividendsUsd !== null ? taxableDividendsUsd : actDivGross;
      const divTaxUsd = nonResidentTaxUsd !== null ? nonResidentTaxUsd : actDivTax;
      const divNetUsd = Number((divGrossUsd - divTaxUsd).toFixed(2));

      // 5. Totals in USD
      const calcTotalUsd = assets.reduce((s, a) => s + (a.originalNetValue || 0), 0);
      const summaryTotalUsd = totalPricedPortfolioUsd ?? eqHoldClosing ?? ((secClosing || 0) + (finalCashUsd || 0)) ?? calcTotalUsd;
      const summaryPrevTotalUsd = eqHoldOpening ?? ((secOpening != null && cashOpening != null) ? (secOpening + cashOpening) : null);
      const netFlowUsd = Number(detectedFlows.reduce((s, f) => s + f.amount, 0).toFixed(2));

      return {
        fileName,
        broker: 'Avenue',
        currency: 'USD',
        fxRate: 5.80,
        fxSource: 'Buscando PTAX...',
        month: refMonth,
        summary: {
          grossTotal: summaryTotalUsd,
          netTotal: summaryTotalUsd,
          prevGrossTotal: summaryPrevTotalUsd,
          prevNetTotal: summaryPrevTotalUsd,
          originalGrossTotal: summaryTotalUsd,
          originalNetTotal: summaryTotalUsd,
          originalPrevNetTotal: summaryPrevTotalUsd,
          byMarket: {
            'RENDA VARIAVEL (OFFSHORE)': { net: secClosing },
            'CAIXA (OFFSHORE)': { net: finalCashUsd }
          }
        },
        dividends: {
          grossUsd: Number(divGrossUsd.toFixed(2)),
          taxUsd: Number(divTaxUsd.toFixed(2)),
          netUsd: divNetUsd,
          items: dividendsList
        },
        calcGrossTotal: calcTotalUsd,
        calcNetTotal: calcTotalUsd,
        netFlow: netFlowUsd,
        detectedFlows,
        rfDebugLines: [],
        assets
      };
    }

    function applyFxRateToAssets(assets, fxRate) {
      const fx = Number(fxRate) > 0 ? Number(fxRate) : 1;
      return assets.map(a => {
        if (a.originalCurrency !== 'USD') return a;
        const origPrice = Number(a.originalPrice) || 0;
        const origGross = Number(a.originalGrossValue) || 0;
        const origNet = Number(a.originalNetValue) || 0;
        const origPrev = a.originalPrevValue != null ? Number(a.originalPrevValue) : null;
        return {
          ...a,
          price: Number((origPrice * fx).toFixed(4)),
          grossValue: Number((origGross * fx).toFixed(2)),
          netValue: Number((origNet * fx).toFixed(2)),
          prevNetValue: origPrev !== null ? Number((origPrev * fx).toFixed(2)) : null
        };
      });
    }

    

    // =========================================================================
    // CLEAR CORRETORA (CLEAR CTVM S/A) — POSIÇÃO CONSOLIDADA PDF PARSER
    // =========================================================================
    function normalizeClearLine(str) {
      if (!str) return '';
      return String(str)
        .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, ' ')
        .replace(/([0-9%A-Za-zÀ-ÿ])(R\$)/g, '$1 $2')
        .replace(/R\$\s*(-?)/gi, 'R$ $1')
        .replace(/\s+/g, ' ')
        .trim();
    }

    function parseClearNumber(raw) {
      if (raw === null || raw === undefined) return NaN;
      let s = String(raw)
        .replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, ' ')
        .trim();
      if (!s || s === '-' || s === '–' || s === '—' || /INDEFINIDO|N\/A/i.test(s)) return NaN;
      s = s.replace(/R\$/gi, '').replace(/%/g, '').replace(/\s+/g, '');
      if (s.startsWith('(') && s.endsWith(')')) s = '-' + s.slice(1, -1);
      // Brazilian format: '.' is always thousands separator, ',' is decimal separator
      s = s.replace(/\./g, '').replace(',', '.');
      const n = parseFloat(s);
      return isNaN(n) ? NaN : n;
    }

    async function extractClearPdfLines(pdf) {
      const allLines = [];
      for (let p = 1; p <= pdf.numPages; p++) {
        const page = await pdf.getPage(p);
        const content = await page.getTextContent();
        const rows = [];
        for (const item of content.items) {
          const cleanItem = String(item.str || '').replace(/[\u00a0\u2000-\u200b\u202f\u205f\u3000]/g, ' ');
          if (!cleanItem.trim()) continue;
          const x = item.transform[4];
          const y = item.transform[5];
          let row = rows.find(r => Math.abs(r.y - y) <= 3.0);
          if (!row) {
            row = { y, items: [] };
            rows.push(row);
          }
          row.items.push({ x, w: item.width || 0, str: cleanItem });
        }
        rows.sort((a, b) => b.y - a.y);
        for (const row of rows) {
          row.items.sort((a, b) => a.x - b.x);
          let lineRaw = '';
          for (let i = 0; i < row.items.length; i++) {
            const cur = row.items[i];
            if (i > 0) {
              const prev = row.items[i - 1];
              const gap = cur.x - (prev.x + prev.w);
              const prevTrim = prev.str.trim();
              const curTrim = cur.str.trim();
              const bothPureNums = /^-?\d[\d.]*$/.test(prevTrim) && /^-?\d[\d.]*$/.test(curTrim);
              const tickerThenNum = /^[A-Z][A-Z0-9]{3}\d{1,2}[A-Z]?$/i.test(prevTrim) && /^-?\d/.test(curTrim);
              if (gap > 0.5 || ((bothPureNums || tickerThenNum) && (cur.x - prev.x) > 12 && gap > -3.0)) {
                lineRaw += ' ';
              }
            }
            lineRaw += cur.str;
          }
          const cleaned = normalizeClearLine(lineRaw);
          if (cleaned) {
            allLines.push({
              page: p,
              y: row.y,
              items: row.items.map(it => ({ x: it.x, w: it.w, str: normalizeClearLine(it.str) })),
              text: cleaned,
              norm: normalizeText(cleaned),
              raw: lineRaw
            });
          }
        }
      }
      return allLines;
    }

    function extractClearMoneyValues(str) {
      const text = normalizeClearLine(str);
      const vals = [];
      const rxRs = /(-?)\s*R\$\s*(-?\d{1,3}(?:\.\d{3})*,\d{2,4}|-?\d+,\d{2,4})/gi;
      let m;
      while ((m = rxRs.exec(text)) !== null) {
        const negPrefix = m[1] === '-' && !m[2].startsWith('-') ? '-' : '';
        const n = parseClearNumber(negPrefix + m[2]);
        if (!isNaN(n)) vals.push(n);
      }
      return vals;
    }

    function findClearCardMoneyByLabel(normLines, labelRx) {
      for (let i = 0; i < normLines.length; i++) {
        const ln = normLines[i];
        if (!labelRx.test(ln.norm)) continue;

        // Determine horizontal X anchor of the matching label item (if available)
        let labelX = null;
        if (Array.isArray(ln.items) && ln.items.length) {
          const hit = ln.items.find(it => labelRx.test(normalizeText(it.str)));
          if (hit) {
            labelX = hit.x;
          } else {
            // Label might span two items on the row
            for (let k = 0; k < ln.items.length; k++) {
              const joined = ln.items.slice(k, k + 3).map(x => x.str).join(' ');
              if (labelRx.test(normalizeText(joined))) {
                labelX = ln.items[k].x;
                break;
              }
            }
          }
        }

        // 1. Check same line first (prefer value to the right of labelX if multiple cards share row)
        const sameVals = extractClearMoneyValues(ln.text);
        if (sameVals.length === 1) return sameVals[0];
        if (sameVals.length > 1 && labelX !== null && Array.isArray(ln.items)) {
          const candidates = [];
          for (let k = 0; k < ln.items.length; k++) {
            const chunk = ln.items.slice(k, k + 2).map(x => x.str).join(' ');
            const mv = extractClearMoneyValues(chunk);
            if (mv.length && ln.items[k].x >= labelX - 5) {
              candidates.push({ x: ln.items[k].x, val: mv[0] });
            }
          }
          if (candidates.length) {
            candidates.sort((a, b) => Math.abs(a.x - labelX) - Math.abs(b.x - labelX));
            return candidates[0].val;
          }
          return sameVals[sameVals.length - 1];
        }

        // 2. Check adjacent line below (i + 1) or above (i - 1) on same page, matching closest X column
        for (const adjIdx of [i + 1, i - 1]) {
          if (adjIdx < 0 || adjIdx >= normLines.length) continue;
          const adj = normLines[adjIdx];
          if (adj.page !== ln.page) continue;
          const adjVals = extractClearMoneyValues(adj.text);
          if (!adjVals.length) continue;
          if (adjVals.length === 1 && /^(-?\s*R\$|\d)/.test(adj.text)) return adjVals[0];
          if (labelX !== null && Array.isArray(adj.items)) {
            const candidates = [];
            for (let k = 0; k < adj.items.length; k++) {
              const chunk = adj.items.slice(k, k + 2).map(x => x.str).join(' ');
              const mv = extractClearMoneyValues(chunk);
              if (mv.length) {
                candidates.push({ dist: Math.abs(adj.items[k].x - labelX), val: mv[0] });
              }
            }
            if (candidates.length) {
              candidates.sort((a, b) => a.dist - b.dist);
              if (candidates[0].dist < 120) return candidates[0].val;
            }
          }
        }
      }
      return null;
    }

    function parseClearPDF(lines, fileName) {
      const normLines = lines.map(l => {
        const text = normalizeClearLine(l.raw || l.text || '');
        return { page: l.page, y: l.y, items: l.items || null, text, norm: normalizeText(text) };
      }).filter(l => l.text.length > 0);

      const fullText = normLines.map(l => l.text).join('\n');
      const fullNorm = normLines.map(l => l.norm).join('\n');

      // 1. Reference Month: prefer "Data de referência: DD/MM/YYYY", fallback "mês/ano"
      let refMonth = null;
      const refDateMatch = fullText.match(/Data\s*de\s*refer[êe]ncia\s*:?\s*(\d{2})\/(\d{2})\/(\d{4})/i);
      if (refDateMatch) {
        refMonth = `${refDateMatch[3]}-${refDateMatch[2]}`;
      }
      if (!refMonth) {
        const ptMonthMatch = fullNorm.match(/\b(JANEIRO|FEVEREIRO|MARCO|ABRIL|MAIO|JUNHO|JULHO|AGOSTO|SETEMBRO|OUTUBRO|NOVEMBRO|DEZEMBRO)\s*(?:DE\s*)?[\/\- ]\s*(20\d{2})\b/);
        if (ptMonthMatch) {
          const mm = PT_MONTHS[ptMonthMatch[1].toLowerCase()];
          if (mm) refMonth = `${ptMonthMatch[2]}-${mm}`;
        }
      }
      if (!refMonth) {
        const fn1 = String(fileName || '').match(/(20\d{2})[-_](\d{2})/);
        const fn2 = String(fileName || '').match(/(\d{2})[-_](20\d{2})/);
        if (fn1) refMonth = `${fn1[1]}-${fn1[2]}`;
        else if (fn2) refMonth = `${fn2[2]}-${fn2[1]}`;
        else refMonth = extractPtMonthYear(fullText) || new Date().toISOString().slice(0, 7);
      }

      // 2. Grand Total ("PATRIMÔNIO TOTAL R$ ...") & Summary Market Totals
      const patrimonioTotal = findClearCardMoneyByLabel(normLines, /PATRIMONIO\s*TOTAL\b/);
      const byMarket = {};

      // 3. Locate start of "POSIÇÃO DETALHADA DOS ATIVOS"
      const idxDetalhada = normLines.findIndex(l => /POSICAO\s*DETALHADA\s*DOS\s*ATIVOS/.test(l.norm));
      const startIdx = idxDetalhada >= 0 ? idxDetalhada : 0;

      // Capture summary-page section totals before POSIÇÃO DETALHADA if present
      for (let i = 0; i < (idxDetalhada > 0 ? idxDetalhada : normLines.length); i++) {
        const ln = normLines[i];
        const mVals = extractClearMoneyValues(ln.text);
        if (mVals.length !== 1) continue;
        const val = mVals[0];
        if (/^ACOES\b/.test(ln.norm) && byMarket.ACOES == null) byMarket.ACOES = { net: val, gross: val };
        else if (/^FUNDOS\s*IMOBILIARIOS\b/.test(ln.norm) && byMarket.FIIS == null) byMarket.FIIS = { net: val, gross: val };
        else if (/^PROVENTOS\b/.test(ln.norm) && byMarket.PROVENTOS == null) byMarket.PROVENTOS = { net: val, gross: val };
        else if (/^SALDO\s*(PROJETADO|EM\s*CONTA|DISPONIVEL|TOTAL\s*PROJETADO)\b/.test(ln.norm) && byMarket.SALDO == null) {
          byMarket.SALDO = { net: val, gross: val };
        }
      }

      const assets = [];
      const seenIds = new Set();
      const proventosItems = [];
      let proventosHeaderTotal = byMarket.PROVENTOS ? byMarket.PROVENTOS.net : null;
      const saldoTotalProjetado = findClearCardMoneyByLabel(normLines, /\bSALDO\s*TOTAL\s*PROJETADO\b/);
      const saldoDisponivelFallback = findClearCardMoneyByLabel(normLines, /\bSALDO\s*DISPONIVEL\b/);
      let saldoHeaderTotal = byMarket.SALDO ? byMarket.SALDO.net : null;

      const tickerLineRx = /^([A-Z][A-Z0-9]{3}\d{1,2}[A-Z]?)\b\s*(.*)$/;
      const isClearSectionOrFooter = (norm) =>
        /^(ACOES|FUNDOS\s+IMOBILIARIOS|PROVENTOS|SALDO\s+PROJETADO|SALDO\s+TOTAL\s+PROJETADO|RENDA\s+FIXA|TESOURO\s+DIRETO|FUNDOS\s+DE\s+INVESTIMENTO|OPCOES|DERIVATIVOS|GARANTIAS|ALUGUEL|EMPRESTIMO|POSICAO\s+DETALHADA|POSICAO\s+CONSOLIDADA|PATRIMONIO\s+TOTAL|DATA\s+DE\s+REFERENCIA|CLEAR\s+CTVM|CLEAR\s+CORRETORA|PAGINA\s+\d|ATIVO\s+QTD|ATIVO\s+INDEXADOR|OUVIDORIA|SAC\b|INFORMACOES\s+IMPORTANTES|NOTAS)\b/.test(norm);

      let section = null;
      for (let i = startIdx; i < normLines.length; i++) {
        const ln = normLines[i];
        const norm = ln.norm;
        const text = ln.text;

        // Ignore page headers/footers without resetting active section
        if (/^(DATA\s+DE\s+REFERENCIA|PAGINA\s+\d|CLEAR\s+CTVM|CLEAR\s+CORRETORA|POSICAO\s+DETALHADA\s+DOS\s+ATIVOS|CNPJ\b|OUVIDORIA\b|SAC\b)/.test(norm)) {
          continue;
        }

        // Section transitions
        if (/^(?:[•\-–—|>\s]*)ACOES(?:\s+POSICAO|\s+R\$|\s*$)/.test(norm)) {
          section = 'ACOES';
          const mVals = extractClearMoneyValues(text);
          if (mVals.length) byMarket.ACOES = { net: mVals[mVals.length - 1], gross: mVals[mVals.length - 1] };
          continue;
        }
        if (/ATIVO\s*QTD\.?\s*DISPONIVEL/.test(norm) && /GARANTIA/.test(norm)) {
          section = 'ACOES';
          continue;
        }
        if (/^(?:[•\-–—|>\s]*)FUNDOS\s*IMOBILIARIOS(?:\s+POSICAO|\s+R\$|\s*$)/.test(norm)) {
          section = 'FIIS';
          const mVals = extractClearMoneyValues(text);
          if (mVals.length) byMarket.FIIS = { net: mVals[mVals.length - 1], gross: mVals[mVals.length - 1] };
          continue;
        }
        if (/ATIVO\s*QTD\.?\s*DISPONIVEL/.test(norm) && !/GARANTIA/.test(norm)) {
          section = 'FIIS';
          continue;
        }
        if (/^(?:[•\-–—|>\s]*)PROVENTOS(?:\s+POSICAO|\s+R\$|\s*$)/.test(norm)) {
          section = 'PROVENTOS';
          const mVals = extractClearMoneyValues(text);
          if (mVals.length) {
            proventosHeaderTotal = mVals[mVals.length - 1];
            byMarket.PROVENTOS = { net: proventosHeaderTotal, gross: proventosHeaderTotal };
          }
          continue;
        }
        if (/ATIVO\s*INDEXADOR\s*DATA/.test(norm)) {
          section = 'PROVENTOS';
          continue;
        }
        if (/^(?:[•\-–—|>\s]*)SALDO\s*PROJETADO(?:\s+POSICAO|\s+R\$|\s*$)/.test(norm)) {
          section = 'SALDO';
          const mVals = extractClearMoneyValues(text);
          if (mVals.length) {
            saldoHeaderTotal = mVals[mVals.length - 1];
            byMarket.SALDO = { net: saldoHeaderTotal, gross: saldoHeaderTotal };
          }
          continue;
        }
        if (/^(RENDA\s+FIXA|TESOURO\s+DIRETO|FUNDOS\s+DE\s+INVESTIMENTO|OPCOES|DERIVATIVOS|GARANTIAS|ALUGUEL|EMPRESTIMO|INFORMACOES\s+IMPORTANTES|NOTAS)\b/.test(norm)) {
          section = 'OTHER';
          continue;
        }

        // Capture standalone "Posição R$ ..." or "Total R$ ..." subheader inside active section
        if (/^(POSICAO|TOTAL)\b/.test(norm)) {
          const mVals = extractClearMoneyValues(text);
          if (mVals.length) {
            const v = mVals[mVals.length - 1];
            if (section === 'ACOES' && byMarket.ACOES == null) byMarket.ACOES = { net: v, gross: v };
            else if (section === 'FIIS' && byMarket.FIIS == null) byMarket.FIIS = { net: v, gross: v };
            else if (section === 'PROVENTOS') {
              proventosHeaderTotal = v;
              byMarket.PROVENTOS = { net: v, gross: v };
            } else if (section === 'SALDO' && saldoHeaderTotal === null) {
              saldoHeaderTotal = v;
            }
          }
          continue;
        }

        // Parse Ações (7 integers) and FIIs (5 integers)
        if (section === 'ACOES' || section === 'FIIS') {
          if (/^ATIVO\b/.test(norm)) continue;
          const tm = text.match(tickerLineRx);
          if (!tm) continue;
          const ticker = tm[1].toUpperCase();
          let rest = tm[2] || '';

          // Handle line wrap if monetary columns spilled onto next line
          if (extractClearMoneyValues(rest).length < 2 && i + 1 < normLines.length) {
            const nxt = normLines[i + 1];
            if (!tickerLineRx.test(nxt.text) && !isClearSectionOrFooter(nxt.norm) && /R\$|\d,\d{2}/.test(nxt.text)) {
              rest = `${rest} ${nxt.text}`.trim();
              i++;
            }
          }

          let moneyVals = extractClearMoneyValues(rest);
          if (moneyVals.length < 2) {
            // Fallback: non-percentage decimal numbers at end of line
            const decMatches = [...rest.matchAll(/(-?\d{1,3}(?:\.\d{3})*,\d{2,4})(?!\s*%)/g)];
            moneyVals = decMatches.map(m => parseClearNumber(m[1])).filter(n => !isNaN(n));
          }
          if (moneyVals.length < 2) continue;

          const price = Number(moneyVals[moneyVals.length - 2].toFixed(4));
          const posicao = Number(moneyVals[moneyVals.length - 1].toFixed(2));

          // Isolate integer quantity columns before Preço Médio / Indefinido / R$ / decimal
          const cutMatch = rest.match(/(?:INDEFINIDO|-?\s*R\$|-?\d{1,3}(?:\.\d{3})*,\d)/i);
          const qtySegment = cutMatch ? rest.slice(0, cutMatch.index) : rest;
          const intTokens = qtySegment.match(/-?\d{1,3}(?:\.\d{3})*|-?\d+/g) || [];
          const ints = intTokens.map(parseClearNumber).filter(n => !isNaN(n));

          const expectedTotalIdx = section === 'ACOES' ? 6 : 4;
          let quantity = 0;
          if (ints.length > expectedTotalIdx) {
            quantity = ints[expectedTotalIdx];
          } else if (ints.length > 0) {
            quantity = ints[ints.length - 1];
          } else if (price > 0 && posicao > 0) {
            quantity = Math.round(posicao / price);
          }

          const isFii = section === 'FIIS';
          const assetId = `CLEAR::${isFii ? 'FII' : 'ACAO'}::${ticker}`;
          if (seenIds.has(assetId)) continue;
          seenIds.add(assetId);

          assets.push({
            id: assetId,
            broker: 'Clear',
            assetClass: isFii ? 'Fundos Imobiliários' : 'Renda Variável',
            name: ticker,
            code: ticker,
            quantity,
            price,
            grossValue: posicao,
            ir: 0,
            iof: 0,
            netValue: posicao,
            prevNetValue: null,
            nominalVariation: null,
            monthReturnPct: null,
            manualFlow: 0
          });
          continue;
        }

        // Parse Proventos Provisionados
        if (section === 'PROVENTOS') {
          if (/^ATIVO\b/.test(norm)) continue;
          const tm = text.match(tickerLineRx);
          if (!tm) continue;
          const ticker = tm[1].toUpperCase();
          let rest = tm[2] || '';

          if (extractClearMoneyValues(rest).length < 1 && i + 1 < normLines.length) {
            const nxt = normLines[i + 1];
            if (!tickerLineRx.test(nxt.text) && !isClearSectionOrFooter(nxt.norm) && /R\$|\d,\d{2}/.test(nxt.text)) {
              rest = `${rest} ${nxt.text}`.trim();
              i++;
            }
          }

          let moneyVals = extractClearMoneyValues(rest);
          if (!moneyVals.length) {
            const decMatches = [...rest.matchAll(/(-?\d{1,3}(?:\.\d{3})*,\d{2})(?!\s*%)/g)];
            moneyVals = decMatches.map(m => parseClearNumber(m[1])).filter(n => !isNaN(n));
          }
          if (!moneyVals.length) continue;

          const provAmount = Number(moneyVals[moneyVals.length - 1].toFixed(2));
          const beforeRs = rest.replace(/(-?\s*R\$\s*)?-?\d{1,3}(?:\.\d{3})*,\d{2}\s*$/i, '').trim();
          const dates = beforeRs.match(/\b\d{2}\/\d{2}\/\d{4}\b/g) || [];
          const payDate = dates.length ? dates[dates.length - 1] : 'A definir';

          const withoutDates = beforeRs
            .replace(/\b\d{2}\/\d{2}\/\d{4}\b/g, ' ')
            .replace(/\b(A\s+DEFINIR|SEM\s+DATA|INDEFINIDO)\b/gi, ' ')
            .replace(/\s+/g, ' ')
            .trim();

          let provQty = null;
          let eventType = withoutDates;
          const trailQtyMatch = withoutDates.match(/^(.*?)\s+(-?\d{1,3}(?:\.\d{3})*(?:,\d+)?)$/);
          if (trailQtyMatch) {
            eventType = trailQtyMatch[1].trim();
            const qn = parseClearNumber(trailQtyMatch[2]);
            if (!isNaN(qn)) provQty = qn;
          } else if (/^\d{1,3}(?:\.\d{3})*$/.test(withoutDates)) {
            provQty = parseClearNumber(withoutDates);
            eventType = 'PROVENTO';
          }
          eventType = eventType.replace(/[-–—\s]+$/, '').trim() || 'PROVENTO';

          proventosItems.push({
            date: payDate,
            ticker,
            type: eventType,
            quantity: provQty,
            amount: provAmount,
            description: `${ticker} — ${eventType}${provQty ? ` (${formatQty(provQty)})` : ''}`
          });
        }
      }

      // Build consolidated Proventos asset if present
      const sumProventosItems = Number(proventosItems.reduce((s, it) => s + (it.amount || 0), 0).toFixed(2));
      const totalProventos = (proventosHeaderTotal !== null && proventosHeaderTotal > 0)
        ? Number(proventosHeaderTotal.toFixed(2))
        : sumProventosItems;

      if (totalProventos > 0) {
        byMarket.PROVENTOS = byMarket.PROVENTOS || { net: totalProventos, gross: totalProventos };
        assets.push({
          id: 'CLEAR::PROVENTOS::BRL',
          broker: 'Clear',
          assetClass: 'Proventos a Receber',
          name: 'Proventos Provisionados (Ações/FIIs)',
          code: 'PROVENTOS',
          quantity: 1,
          price: totalProventos,
          grossValue: totalProventos,
          ir: 0,
          iof: 0,
          netValue: totalProventos,
          prevNetValue: null,
          nominalVariation: null,
          monthReturnPct: null,
          manualFlow: 0
        });
      }

      // Build Saldo Projetado / Cash asset if present
      const saldoFinal = saldoTotalProjetado !== null
        ? Number(saldoTotalProjetado.toFixed(2))
        : (saldoHeaderTotal !== null
          ? Number(saldoHeaderTotal.toFixed(2))
          : (saldoDisponivelFallback !== null ? Number(saldoDisponivelFallback.toFixed(2)) : null));

      if (saldoFinal !== null) {
        byMarket.SALDO = byMarket.SALDO || { net: saldoFinal, gross: saldoFinal };
        assets.push({
          id: 'CLEAR::CASH::BRL',
          broker: 'Clear',
          assetClass: 'Conta Corrente',
          name: 'Saldo Projetado Clear',
          code: 'BRL',
          quantity: 1,
          price: saldoFinal,
          grossValue: saldoFinal,
          ir: 0,
          iof: 0,
          netValue: saldoFinal,
          prevNetValue: null,
          nominalVariation: null,
          monthReturnPct: null,
          manualFlow: 0
        });
      }

      const calcTotal = Number(assets.reduce((s, a) => s + (a.netValue || 0), 0).toFixed(2));
      const finalSummaryTotal = patrimonioTotal !== null ? Number(patrimonioTotal.toFixed(2)) : calcTotal;

      return {
        fileName,
        month: refMonth,
        broker: 'Clear',
        currency: 'BRL',
        fxRate: 1,
        summary: {
          grossTotal: finalSummaryTotal,
          netTotal: finalSummaryTotal,
          prevGrossTotal: null,
          prevNetTotal: null,
          byMarket
        },
        netFlow: 0,
        detectedFlows: [],
        dividends: (totalProventos > 0 || proventosItems.length > 0) ? {
          currency: 'BRL',
          totalBrl: totalProventos,
          items: proventosItems
        } : null,
        assets,
        debugLines: normLines.slice(0, 140).map(l => `[P${l.page}] ${l.text}`)
      };
    }

    // --- PDF Upload & Preview Modal Flow (Auto-detects BTG, Avenue & Clear) ---

export { applyFxRateToAssets };

export async function parseInvestmentPdf(
  buffer: ArrayBuffer,
  fileName: string
): Promise<ParsedPdfInvestmentResult> {
  const pdf = await pdfjsLib.getDocument({ data: buffer.slice(0) }).promise;
  const lines = await extractPdfLines(pdf);
  const headRaw = lines
    .filter((l: any) => l.page <= 2)
    .map((l: any) => l.raw || l.text)
    .join(" ");
  const fullNorm = normalizeText(
    lines.map((l: any) => (l.raw || l.text || "").replace(/\u00a0/g, " ")).join(" ")
  );
  const fnNorm = normalizeText(fileName);

  const isAvenue =
    /AVENUE/i.test(headRaw) &&
    /(PORTFOLIO\s+SUMMARY|AVENUE\s+ACCOUNT\s+NUMBER|AVENUE\s+SECURITIES)/i.test(headRaw);
  const isClear =
    !isAvenue &&
    (/(CLEAR\s*CTVM|CLEAR\s*CORRETORA)/.test(fullNorm) ||
      /POSICAO\s*DETALHADA\s*DOS\s*ATIVOS/.test(fullNorm) ||
      (/POSICAO\s*CONSOLIDADA/.test(fullNorm) &&
        (/SALDO\s*TOTAL\s*PROJETADO/.test(fullNorm) ||
          /ULTIMA\s*COTACAO/.test(fullNorm) ||
          /\bCLEAR\b/.test(fullNorm) ||
          /\bCLEAR\b/.test(fnNorm))));

  let parsed: any;
  if (isAvenue) {
    parsed = parseAvenuePDF(lines, fileName);
    const fxInfo = await fetchUsdBrlForMonth(parsed.month);
    parsed.fxRate = fxInfo.rate;
    parsed.fxSource = fxInfo.source;
  } else if (isClear) {
    const clearLines = await extractClearPdfLines(pdf);
    parsed = parseClearPDF(clearLines, fileName);
    parsed.currency = "BRL";
    parsed.fxRate = 1;
    parsed.fxSource = "";
  } else {
    parsed = await parseBtgInvestmentPdf(buffer, fileName);
    parsed.currency = "BRL";
    parsed.fxRate = 1;
    parsed.fxSource = "";
    parsed.debugLines = lines.slice(0, 120).map((l: any) => `[P${l.page}] ${l.text}`);
  }

  return {
    broker: parsed.broker || "BTG",
    fileName,
    month: parsed.month || new Date().toISOString().slice(0, 7),
    currency: parsed.currency === "USD" ? "USD" : "BRL",
    fxRate: Number(parsed.fxRate) || 1,
    fxSource: parsed.fxSource || "",
    netFlow: Number(parsed.netFlow) || 0,
    assets: (parsed.assets || []) as InvestmentAsset[],
    summary: parsed.summary || {},
    warnings: Array.isArray(parsed.warnings) ? parsed.warnings : [],
    rfDebugLines: Array.isArray(parsed.rfDebugLines)
      ? parsed.rfDebugLines
      : Array.isArray(parsed.debugLines)
        ? parsed.debugLines
        : [],
  };
}
