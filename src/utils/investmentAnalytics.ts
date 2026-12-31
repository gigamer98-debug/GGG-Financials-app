import { INV_CLASS_ORDER } from '../constants/finance';
import type {
  AssetAnalytics,
  BrokerFilter,
  BrokerName,
  DisplayCurrency,
  InvestmentAsset,
  InvestmentsState,
  PortfolioMonthPoint,
} from '../types/finance';
import { formatMonthLabel } from './formatters';

export interface BrokerMonthData {
  assets: InvestmentAsset[];
  grossTotal: number;
  netTotal: number;
  prevNetTotal: number | null;
  netFlow: number;
  brokerKeys: BrokerName[];
  currency: DisplayCurrency;
  dividendsUsd: number;
  clearProventos: number;
  fxRate: number | null;
}

export function getActiveInvCurrency(
  brokerFilter: BrokerFilter,
  displayCurrency: DisplayCurrency
): DisplayCurrency {
  return brokerFilter === 'Avenue' ? displayCurrency : 'BRL';
}

export function getSortedInvMonths(
  invState: InvestmentsState,
  brokerFilter: BrokerFilter = 'ALL'
): string[] {
  return Object.keys(invState.snapshots || {})
    .filter((m) => {
      const snap = invState.snapshots[m];
      if (!snap || !snap.brokers) return false;
      if (brokerFilter === 'ALL') return Object.keys(snap.brokers).length > 0;
      return Boolean(snap.brokers[brokerFilter]);
    })
    .sort();
}

export function getBrokerDataForMonth(
  invState: InvestmentsState,
  month: string,
  brokerFilter: BrokerFilter = 'ALL',
  currencyMode: DisplayCurrency = 'BRL'
): BrokerMonthData {
  const snap = invState.snapshots[month];
  if (!snap || !snap.brokers) {
    return {
      assets: [],
      grossTotal: 0,
      netTotal: 0,
      prevNetTotal: null,
      netFlow: 0,
      brokerKeys: [],
      currency: currencyMode,
      dividendsUsd: 0,
      clearProventos: 0,
      fxRate: null,
    };
  }

  const brokerKeys = (
    brokerFilter === 'ALL'
      ? (Object.keys(snap.brokers) as BrokerName[])
      : snap.brokers[brokerFilter]
        ? [brokerFilter]
        : []
  ).filter((bk) => Boolean(snap.brokers[bk]));

  const assets: InvestmentAsset[] = [];
  let grossTotal = 0;
  let netTotal = 0;
  let prevNetTotal = 0;
  let hasPrevSummary = brokerKeys.length > 0;
  let netFlow = 0;
  let dividendsUsd = 0;
  let clearProventos = 0;
  let avenueFxRate: number | null = null;

  for (const bk of brokerKeys) {
    const bd = snap.brokers[bk];
    if (!bd) continue;
    const isUsdBroker = bd.currency === 'USD' || bk === 'Avenue';
    const fx = Number(bd.fxRate) || 1;
    if (isUsdBroker) avenueFxRate = fx;
    if (bd.summary?.dividendsUsd) dividendsUsd += Number(bd.summary.dividendsUsd) || 0;
    if (bd.summary?.clearProventos) clearProventos += Number(bd.summary.clearProventos) || 0;

    for (const a of bd.assets || []) {
      if (currencyMode === 'USD' && isUsdBroker) {
        const origGross = a.originalGrossValue ?? (fx ? a.grossValue / fx : a.grossValue);
        const origNet = a.originalNetValue ?? (fx ? a.netValue / fx : a.netValue);
        const rawUnitPrice = a.price ?? a.unitPrice ?? null;
        const origPrice =
          a.originalPrice !== undefined
            ? a.originalPrice
            : a.originalUnitPrice !== undefined
              ? a.originalUnitPrice
              : rawUnitPrice !== null && fx
                ? rawUnitPrice / fx
                : rawUnitPrice;
        assets.push({
          ...a,
          grossValue: origGross,
          netValue: origNet,
          price: origPrice,
          unitPrice: origPrice,
        });
        grossTotal += origGross || 0;
        netTotal += origNet || 0;
      } else {
        assets.push(a);
        grossTotal += a.grossValue || 0;
        netTotal += a.netValue || 0;
      }
    }

    const rawFlow = Number(bd.netFlow) || 0;
    netFlow +=
      currencyMode === 'USD' && isUsdBroker
        ? rawFlow
        : isUsdBroker
          ? rawFlow * fx
          : rawFlow;

    if (currencyMode === 'USD' && isUsdBroker) {
      if (bd.summary && bd.summary.originalPrevNetTotal != null) {
        prevNetTotal += Number(bd.summary.originalPrevNetTotal) || 0;
      } else {
        hasPrevSummary = false;
      }
    } else if (bd.summary && bd.summary.prevNetTotal != null) {
      prevNetTotal += Number(bd.summary.prevNetTotal) || 0;
    } else {
      hasPrevSummary = false;
    }
  }

  return {
    assets,
    grossTotal,
    netTotal,
    prevNetTotal: hasPrevSummary ? prevNetTotal : null,
    netFlow,
    brokerKeys,
    currency: currencyMode,
    dividendsUsd,
    clearProventos,
    fxRate: avenueFxRate,
  };
}

export function computePortfolioSeries(
  invState: InvestmentsState,
  brokerFilter: BrokerFilter = 'ALL',
  displayCurrency: DisplayCurrency = 'BRL'
): PortfolioMonthPoint[] {
  const curr = getActiveInvCurrency(brokerFilter, displayCurrency);
  const months = getSortedInvMonths(invState, brokerFilter);
  const series: PortfolioMonthPoint[] = [];

  let cumFactor = 1;
  let cumFlow = 0;
  let cumGainBrl = 0;
  let hasAnyGain = false;

  for (let i = 0; i < months.length; i++) {
    const m = months[i];
    const prevMonth = i > 0 ? months[i - 1] : null;
    const cur = getBrokerDataForMonth(invState, m, brokerFilter, curr);
    const vEnd = cur.netTotal;
    const flow = cur.netFlow;
    cumFlow += flow;

    let compStart = 0;
    let compEnd = 0;
    let compFlow = 0;
    let hasComparable = false;
    const gapNotes: string[] = [];

    for (const bk of cur.brokerKeys) {
      const curBk = getBrokerDataForMonth(invState, m, bk, curr);
      const prevBk = prevMonth ? getBrokerDataForMonth(invState, prevMonth, bk, curr) : null;
      let bkStart: number | null = null;
      if (prevBk && prevBk.netTotal > 0) {
        bkStart = prevBk.netTotal;
      } else if (curBk.prevNetTotal !== null && curBk.prevNetTotal > 0) {
        bkStart = curBk.prevNetTotal;
      } else if (i > 0 || cur.brokerKeys.length > 1) {
        gapNotes.push(
          `${bk} sem saldo anterior em ${formatMonthLabel(m)} (desconsiderada da rentabilidade deste mês)`
        );
      }

      if (bkStart !== null && bkStart > 0) {
        compStart += bkStart;
        compEnd += curBk.netTotal;
        compFlow += curBk.netFlow;
        hasComparable = true;
      }
    }

    const missingBrokers: BrokerName[] = [];
    if (brokerFilter === 'ALL' && prevMonth) {
      const prevSnap = invState.snapshots[prevMonth];
      if (prevSnap?.brokers) {
        for (const bk of Object.keys(prevSnap.brokers) as BrokerName[]) {
          if (!cur.brokerKeys.includes(bk)) {
            missingBrokers.push(bk);
          }
        }
      }
    }
    if (missingBrokers.length) {
      gapNotes.push(
        `${missingBrokers.join(', ')} presente(s) em ${formatMonthLabel(prevMonth || '')} mas ausente(s) em ${formatMonthLabel(m)} — rentabilidade calculada apenas sobre corretoras com base completa`
      );
    }

    let monthReturn: number | null = null;
    let monthGainBrl: number | null = null;
    let variationBrl: number | null = null;
    let variationPct: number | null = null;

    if (hasComparable && compStart > 0) {
      variationBrl = compEnd - compStart;
      variationPct = (variationBrl / compStart) * 100;
      monthGainBrl = compEnd - compStart - compFlow;
      cumGainBrl += monthGainBrl;
      hasAnyGain = true;
      const denom = compStart + 0.5 * compFlow;
      monthReturn = denom > 0 ? monthGainBrl / denom : 0;
      cumFactor *= 1 + monthReturn;
    }

    const byClass: Record<string, number> = {};
    INV_CLASS_ORDER.forEach((c) => {
      byClass[c] = 0;
    });
    cur.assets.forEach((a) => {
      const cls = a.assetClass || 'Renda Fixa';
      byClass[cls] = (byClass[cls] || 0) + (a.netValue || 0);
    });

    series.push({
      month: m,
      currency: curr,
      grossTotal: cur.grossTotal,
      netTotal: vEnd,
      prevNetTotal: hasComparable ? compStart : null,
      netFlow: flow,
      compFlow: hasComparable ? compFlow : flow,
      cumFlow,
      variationBrl,
      variationPct,
      monthGainBrl,
      cumGainBrl: hasAnyGain ? cumGainBrl : null,
      monthReturnPct: monthReturn !== null ? monthReturn * 100 : null,
      cumReturnPct: (cumFactor - 1) * 100,
      dividendsUsd: cur.dividendsUsd,
      clearProventos: cur.clearProventos,
      fxRate: cur.fxRate,
      missingBrokers,
      gapNotes,
      byClass,
      assets: cur.assets,
    });
  }

  return series;
}

export function computeAssetAnalytics(
  invState: InvestmentsState,
  asset: InvestmentAsset,
  targetMonth: string,
  brokerFilter: BrokerFilter = 'ALL',
  displayCurrency: DisplayCurrency = 'BRL'
): AssetAnalytics {
  const curr = getActiveInvCurrency(brokerFilter, displayCurrency);
  const months = getSortedInvMonths(invState, brokerFilter).filter((m) => m <= targetMonth);

  let prevNet: number | null = null;
  let cumFactor = 1;
  let hasAnyReturn = false;
  let monthGainBrl: number | null = null;
  let monthReturnPct: number | null = null;
  let firstNet: number | null = null;
  let totalFlow = 0;

  for (const m of months) {
    const curData = getBrokerDataForMonth(invState, m, brokerFilter, curr);
    const a = curData.assets.find((x) => x.id === asset.id);
    if (!a) continue;

    const aFlow = Number(a.manualFlow) || 0;
    const basePrev =
      prevNet !== null ? prevNet : a.prevNetValue != null ? Number(a.prevNetValue) : null;
    if (firstNet === null) {
      firstNet = basePrev !== null && basePrev > 0 ? basePrev : a.netValue;
    }
    totalFlow += aFlow;

    let rPct: number | null = null;
    let gBrl: number | null = null;
    const useNativePct =
      a.monthReturnPct != null &&
      aFlow === 0 &&
      (a.originalCurrency !== 'USD' || curr === 'USD' || basePrev === null);
    if (useNativePct) {
      rPct = Number(a.monthReturnPct);
    }

    if (basePrev !== null && basePrev > 0) {
      gBrl = a.netValue - basePrev - aFlow;
      if (rPct === null) {
        const denom = basePrev + 0.5 * aFlow;
        rPct = denom > 0 ? (gBrl / denom) * 100 : 0;
      }
    } else if (a.nominalVariation != null && aFlow === 0) {
      gBrl =
        a.originalCurrency === 'USD' && curr === 'BRL' && curData.fxRate
          ? Number(a.nominalVariation) * curData.fxRate
          : Number(a.nominalVariation);
    }

    if (rPct !== null) {
      cumFactor *= 1 + rPct / 100;
      hasAnyReturn = true;
    }
    if (m === targetMonth) {
      monthGainBrl = gBrl;
      monthReturnPct = rPct;
    }
    prevNet = a.netValue;
  }

  const prevMonthList = months.slice(0, -1);
  let directPrevNet = asset.prevNetValue != null ? Number(asset.prevNetValue) : null;
  if (prevMonthList.length) {
    const prevSnap = getBrokerDataForMonth(
      invState,
      prevMonthList[prevMonthList.length - 1],
      brokerFilter,
      curr
    );
    const prevAsset = prevSnap.assets.find((x) => x.id === asset.id);
    if (prevAsset) directPrevNet = prevAsset.netValue;
  }

  return {
    prevNet: directPrevNet,
    monthGainBrl,
    monthReturnPct,
    cumReturnPct: hasAnyReturn ? (cumFactor - 1) * 100 : null,
    cumGainBrl: firstNet !== null ? asset.netValue - firstNet - totalFlow : monthGainBrl,
  };
}

export function computeClassMonthlyReturn(
  invState: InvestmentsState,
  cls: string,
  month: string,
  prevMonth: string | null,
  brokerFilter: BrokerFilter,
  curr: DisplayCurrency = 'BRL'
): { currentTotal: number; gainBrl: number | null; returnPct: number | null } {
  const curData = getBrokerDataForMonth(invState, month, brokerFilter, curr);
  const curAssets = curData.assets.filter((a) => (a.assetClass || 'Renda Fixa') === cls);
  const currentTotal = curAssets.reduce((s, a) => s + (a.netValue || 0), 0);
  if (!curAssets.length) return { currentTotal: 0, gainBrl: null, returnPct: null };

  const prevData = prevMonth
    ? getBrokerDataForMonth(invState, prevMonth, brokerFilter, curr)
    : null;

  let totalGain = 0;
  let totalBase = 0;
  let hasData = false;

  for (const a of curAssets) {
    const prevMatch = prevData?.assets.find((x) => x.id === a.id);
    const base = prevMatch ? prevMatch.netValue : a.prevNetValue ?? null;
    const flow = Number(a.manualFlow) || 0;
    if (base != null && base > 0) {
      totalGain += a.netValue - base - flow;
      totalBase += base + 0.5 * flow;
      hasData = true;
    } else if (a.nominalVariation != null && flow === 0) {
      const gain =
        a.originalCurrency === 'USD' && curr === 'BRL' && curData.fxRate
          ? Number(a.nominalVariation) * curData.fxRate
          : Number(a.nominalVariation);
      totalGain += gain;
      totalBase += Math.max(a.netValue - gain, 0);
      hasData = true;
    }
  }

  return {
    currentTotal,
    gainBrl: hasData ? totalGain : null,
    returnPct: hasData && totalBase > 0 ? (totalGain / totalBase) * 100 : null,
  };
}
