import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { AlertTriangle, FileText, SlidersHorizontal } from 'lucide-react';
import {
  INV_BROKER_COLORS,
  INV_CLASS_COLORS,
  INV_CLASS_ORDER,
} from '../constants/finance';
import type {
  BrokerFilter,
  BrokerName,
  DisplayCurrency,
  InvestmentsState,
} from '../types/finance';
import {
  formatInvMoney,
  formatMonthLabel,
  formatPctSigned,
  formatPrice,
  formatQty,
} from '../utils/formatters';
import {
  computeAssetAnalytics,
  computeClassMonthlyReturn,
  computePortfolioSeries,
  getActiveInvCurrency,
} from '../utils/investmentAnalytics';
import { ChartCanvas } from './ChartCanvas';
import type { AssetFlowTarget } from './modals/AssetFlowModal';

interface InvestmentsTabProps {
  investments: InvestmentsState;
  onUploadPdf: (file: File) => void;
  onOpenAssetFlow: (target: AssetFlowTarget) => void;
}

export function InvestmentsTab({
  investments,
  onUploadPdf,
  onOpenAssetFlow,
}: InvestmentsTabProps) {
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const [brokerFilter, setBrokerFilter] = useState<BrokerFilter>('ALL');
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>('BRL');
  const [allocMode, setAllocMode] = useState<'class' | 'broker'>('class');
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('');
  const [classFilter, setClassFilter] = useState<string>('ALL');

  const activeCurrency = getActiveInvCurrency(brokerFilter, displayCurrency);

  const fullSeries = useMemo(
    () => computePortfolioSeries(investments, brokerFilter, displayCurrency),
    [investments, brokerFilter, displayCurrency]
  );

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    fullSeries.forEach((p) => set.add(p.month.slice(0, 4)));
    return Array.from(set).sort().reverse();
  }, [fullSeries]);

  const effectiveYear =
    selectedYear !== 'ALL' && !availableYears.includes(selectedYear)
      ? 'ALL'
      : selectedYear;

  const visibleSeries = useMemo(
    () =>
      effectiveYear === 'ALL'
        ? fullSeries
        : fullSeries.filter((p) => p.month.startsWith(effectiveYear)),
    [fullSeries, effectiveYear]
  );

  const activeMonth = useMemo(() => {
    if (selectedMonth && visibleSeries.some((p) => p.month === selectedMonth)) {
      return selectedMonth;
    }
    return visibleSeries.length ? visibleSeries[visibleSeries.length - 1].month : '';
  }, [visibleSeries, selectedMonth]);

  const currentIdx = fullSeries.findIndex((p) => p.month === activeMonth);
  const currentPoint = currentIdx >= 0 ? fullSeries[currentIdx] : null;
  const prevMonth = currentIdx > 0 ? fullSeries[currentIdx - 1].month : null;

  const evolutionChartConfig = useMemo<ChartConfiguration>(() => {
    return {
      type: 'line',
      data: {
        labels: visibleSeries.map((p) => formatMonthLabel(p.month)),
        datasets: [
          {
            label: 'Patrimônio Líquido',
            data: visibleSeries.map((p) => Number(p.netTotal.toFixed(2))),
            borderColor: '#007a49',
            backgroundColor: 'rgba(0, 122, 73, 0.14)',
            fill: true,
            tension: 0.25,
            pointRadius: 3,
          },
          {
            label: 'Aportes Acumulados',
            data: visibleSeries.map((p) => Number(p.cumFlow.toFixed(2))),
            borderColor: '#c9a84c',
            borderDash: [5, 5],
            fill: false,
            tension: 0.2,
            pointRadius: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        scales: {
          x: {
            grid: { display: false },
            ticks: { color: '#8ea89a', font: { size: 11 } },
          },
          y: {
            grid: { color: '#11291e' },
            ticks: {
              color: '#8ea89a',
              font: { size: 11 },
              callback: (v) =>
                activeCurrency === 'USD'
                  ? `US$ ${Number(v).toLocaleString('pt-BR')}`
                  : `R$ ${Number(v).toLocaleString('pt-BR')}`,
            },
          },
        },
        plugins: {
          legend: {
            position: 'top',
            align: 'end',
            labels: { color: '#b5cdc0', boxWidth: 10, font: { size: 11 } },
          },
          tooltip: {
            backgroundColor: '#06120d',
            borderColor: '#1a3a2b',
            borderWidth: 1,
            callbacks: {
              label: (ctx) =>
                ` ${ctx.dataset.label}: ${formatInvMoney(Number(ctx.raw) || 0, activeCurrency)}`,
            },
          },
        },
      },
    };
  }, [visibleSeries, activeCurrency]);

  const allocationSlices = useMemo(() => {
    if (!currentPoint) return [];
    if (allocMode === 'broker') {
      const byBroker: Record<string, number> = {};
      currentPoint.assets.forEach((a) => {
        byBroker[a.broker] = (byBroker[a.broker] || 0) + (a.netValue || 0);
      });
      return Object.entries(byBroker)
        .filter(([, v]) => v > 0.01)
        .sort((a, b) => b[1] - a[1])
        .map(([label, value]) => ({
          label,
          value,
          color: INV_BROKER_COLORS[label as BrokerName] || '#5ab88f',
        }));
    }

    return Object.entries(currentPoint.byClass)
      .filter(([, v]) => v > 0.01)
      .sort((a, b) => b[1] - a[1])
      .map(([label, value]) => ({
        label,
        value,
        color: INV_CLASS_COLORS[label] || '#5ab88f',
      }));
  }, [currentPoint, allocMode]);

  const allocationChartConfig = useMemo<ChartConfiguration>(() => {
    return {
      type: 'doughnut',
      data: {
        labels: allocationSlices.map((s) => s.label),
        datasets: [
          {
            data: allocationSlices.map((s) => Number(s.value.toFixed(2))),
            backgroundColor: allocationSlices.map((s) => s.color),
            borderColor: '#081711',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '66%',
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#06120d',
            borderColor: '#1a3a2b',
            borderWidth: 1,
            callbacks: {
              label: (ctx) =>
                ` ${ctx.label}: ${formatInvMoney(Number(ctx.raw) || 0, activeCurrency)}`,
            },
          },
        },
      },
    };
  }, [allocationSlices, activeCurrency]);

  const classReturnRows = useMemo(() => {
    if (!currentPoint) return [];
    return INV_CLASS_ORDER.map((cls) => ({
      cls,
      ...computeClassMonthlyReturn(
        investments,
        cls,
        currentPoint.month,
        prevMonth,
        brokerFilter,
        activeCurrency
      ),
    })).filter((r) => r.currentTotal > 0.01);
  }, [investments, currentPoint, prevMonth, brokerFilter, activeCurrency]);

  const displayedAssets = useMemo(() => {
    if (!currentPoint) return [];
    return currentPoint.assets
      .filter((a) => classFilter === 'ALL' || a.assetClass === classFilter)
      .sort((a, b) => (b.netValue || 0) - (a.netValue || 0));
  }, [currentPoint, classFilter]);

  if (fullSeries.length === 0) {
    return (
      <section className="py-16 px-6 rounded-xl bg-[#081711] border border-[#142e22] text-center max-w-2xl mx-auto">
        <FileText className="w-10 h-10 text-[#c9a84c] mx-auto mb-4" aria-hidden="true" />
        <h1 className="text-xl font-semibold text-[#f0f7f3]">
          Consolide seu Patrimônio e Investimentos
        </h1>
        <p className="text-sm text-[#8ea89a] mt-2 leading-relaxed max-w-md mx-auto">
          Importe PDFs de posição consolidada do BTG Pactual, Clear Corretora ou Avenue Securities
          para acompanhar evolução patrimonial, rentabilidade ajustada por fluxo e alocação.
        </p>
        <div className="mt-6">
          <button
            type="button"
            onClick={() => pdfInputRef.current?.click()}
            className="px-5 py-2.5 rounded-lg bg-[#006039] hover:bg-[#007a49] text-white text-xs font-semibold transition-colors"
          >
            Importar PDF de Investimentos
          </button>
          <input
            ref={pdfInputRef}
            type="file"
            accept=".pdf"
            className="hidden"
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              const file = e.target.files?.[0];
              if (file) onUploadPdf(file);
              e.target.value = '';
            }}
          />
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#f0f7f3] tracking-tight">
            Patrimônio & Investimentos
          </h1>
          <p className="text-xs sm:text-sm text-[#8ea89a] mt-0.5">
            Referência: {currentPoint ? formatMonthLabel(currentPoint.month) : '—'} ·{' '}
            {brokerFilter === 'ALL' ? 'Consolidado (Todas as Corretoras)' : brokerFilter}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Filtrar corretora"
            className="inline-flex items-center p-1 rounded-lg bg-[#081711] border border-[#142e22]"
          >
            {(['ALL', 'BTG', 'Clear', 'Avenue'] as BrokerFilter[]).map((bk) => (
              <button
                key={bk}
                type="button"
                onClick={() => setBrokerFilter(bk)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                  brokerFilter === bk
                    ? 'bg-[#006039] text-white'
                    : 'text-[#8ea89a] hover:text-[#e6efe9]'
                }`}
              >
                {bk === 'ALL' ? 'Todas' : bk}
              </button>
            ))}
          </div>

          {brokerFilter === 'Avenue' && (
            <div
              role="group"
              aria-label="Moeda de exibição"
              className="inline-flex items-center p-1 rounded-lg bg-[#081711] border border-[#142e22]"
            >
              {(['BRL', 'USD'] as DisplayCurrency[]).map((curr) => (
                <button
                  key={curr}
                  type="button"
                  onClick={() => setDisplayCurrency(curr)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium ${
                    displayCurrency === curr
                      ? 'bg-[#c9a84c] text-[#050d0a]'
                      : 'text-[#8ea89a] hover:text-[#e6efe9]'
                  }`}
                >
                  {curr}
                </button>
              ))}
            </div>
          )}

          <select
            aria-label="Ano de investimentos"
            value={effectiveYear}
            onChange={(e) => setSelectedYear(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#081711] border border-[#142e22] text-xs text-[#e6efe9]"
          >
            <option value="ALL">Todos os anos</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Mês de referência"
            value={activeMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#081711] border border-[#142e22] text-xs text-[#e6efe9]"
          >
            {[...visibleSeries].reverse().map((p) => (
              <option key={p.month} value={p.month}>
                {formatMonthLabel(p.month)}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => pdfInputRef.current?.click()}
            className="px-3.5 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] text-white text-xs font-semibold whitespace-nowrap transition-colors"
          >
            Importar PDF
          </button>
          <input
            ref={pdfInputRef}
            type="file"
            accept=".pdf"
            className="hidden"
            onChange={(e: ChangeEvent<HTMLInputElement>) => {
              const file = e.target.files?.[0];
              if (file) onUploadPdf(file);
              e.target.value = '';
            }}
          />
        </div>
      </div>

      {/* Gap Warning */}
      {currentPoint && currentPoint.gapNotes.length > 0 && (
        <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-amber-950/35 border border-amber-800/50 text-xs text-amber-200">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="space-y-0.5">
            {currentPoint.gapNotes.map((note, idx) => (
              <p key={idx}>{note}</p>
            ))}
          </div>
        </div>
      )}

      {/* KPI Strip */}
      {currentPoint && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22]">
            <p className="text-xs text-[#8ea89a]">Patrimônio Líquido</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-[#f0f7f3] mt-2">
              {formatInvMoney(currentPoint.netTotal, activeCurrency)}
            </p>
            <p className="text-xs text-[#6f8c7d] mt-1.5 font-mono tabular-nums">
              Bruto: {formatInvMoney(currentPoint.grossTotal, activeCurrency)}
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22]">
            <p className="text-xs text-[#8ea89a]">Ganho / Rendimento no Mês</p>
            <p
              className={`text-2xl font-semibold font-mono tabular-nums mt-2 ${
                (currentPoint.monthGainBrl ?? 0) >= 0 ? 'text-[#5ee0a4]' : 'text-rose-400'
              }`}
            >
              {currentPoint.monthGainBrl !== null
                ? formatInvMoney(currentPoint.monthGainBrl, activeCurrency)
                : '—'}
            </p>
            <p className="text-xs text-[#6f8c7d] mt-1.5 font-mono tabular-nums">
              Rentabilidade mês: {formatPctSigned(currentPoint.monthReturnPct)}
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22]">
            <p className="text-xs text-[#8ea89a]">Fluxo Líquido do Mês</p>
            <p className="text-2xl font-semibold font-mono tabular-nums text-[#c9a84c] mt-2">
              {formatInvMoney(currentPoint.netFlow, activeCurrency)}
            </p>
            <p className="text-xs text-[#6f8c7d] mt-1.5 font-mono tabular-nums">
              Acumulado: {formatInvMoney(currentPoint.cumFlow, activeCurrency)}
            </p>
          </div>

          <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22]">
            <p className="text-xs text-[#8ea89a]">Rentabilidade Acumulada</p>
            <p
              className={`text-2xl font-semibold font-mono tabular-nums mt-2 ${
                currentPoint.cumReturnPct >= 0 ? 'text-[#5ee0a4]' : 'text-rose-400'
              }`}
            >
              {formatPctSigned(currentPoint.cumReturnPct)}
            </p>
            <p className="text-xs text-[#6f8c7d] mt-1.5 font-mono tabular-nums">
              {currentPoint.cumGainBrl !== null
                ? `Ganho acum.: ${formatInvMoney(currentPoint.cumGainBrl, activeCurrency)}`
                : 'Aguardando 2º mês'}
            </p>
          </div>
        </div>
      )}

      {/* Charts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        <div className="lg:col-span-7 p-5 rounded-xl bg-[#081711] border border-[#142e22] flex flex-col">
          <h2 className="text-sm font-semibold text-[#f0f7f3] mb-4">
            Evolução Patrimonial
          </h2>
          <div className="h-64 flex-1">
            <ChartCanvas
              config={evolutionChartConfig}
              ariaLabel="Gráfico de evolução patrimonial"
            />
          </div>
        </div>

        <div className="lg:col-span-5 p-5 rounded-xl bg-[#081711] border border-[#142e22] flex flex-col">
          <div className="flex items-center justify-between gap-2 mb-4">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">Alocação Atual</h2>
            <div className="inline-flex p-0.5 rounded-md bg-[#050d0a] border border-[#142e22] text-[11px]">
              <button
                type="button"
                onClick={() => setAllocMode('class')}
                className={`px-2 py-1 rounded ${
                  allocMode === 'class' ? 'bg-[#006039] text-white' : 'text-[#8ea89a]'
                }`}
              >
                Por Classe
              </button>
              <button
                type="button"
                onClick={() => setAllocMode('broker')}
                className={`px-2 py-1 rounded ${
                  allocMode === 'broker' ? 'bg-[#006039] text-white' : 'text-[#8ea89a]'
                }`}
              >
                Por Corretora
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center flex-1">
            <div className="h-48">
              <ChartCanvas
                config={allocationChartConfig}
                ariaLabel="Gráfico de alocação da carteira"
              />
            </div>
            <div className="space-y-2 max-h-52 overflow-y-auto pr-1">
              {allocationSlices.map((s) => {
                const pct =
                  currentPoint && currentPoint.netTotal > 0
                    ? (s.value / currentPoint.netTotal) * 100
                    : 0;
                return (
                  <div key={s.label} className="flex items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: s.color }}
                      />
                      <span className="text-[#d6e6dd] truncate">{s.label}</span>
                    </div>
                    <span className="font-mono tabular-nums text-[#f0f7f3] shrink-0">
                      {pct.toFixed(1)}%
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      {/* Class Returns & Monthly History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-5 rounded-xl bg-[#081711] border border-[#142e22] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#142e22]">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">
              Retorno por Classe no Mês
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#06120d] border-b border-[#142e22] text-[#8ea89a]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Classe</th>
                  <th className="py-2.5 px-3 font-medium text-right">Saldo</th>
                  <th className="py-2.5 px-4 font-medium text-right">Mês %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#10261c]">
                {classReturnRows.map((r) => (
                  <tr key={r.cls} className="hover:bg-[#0d2219]/50">
                    <td className="py-2.5 px-4 text-[#e6efe9]">{r.cls}</td>
                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#d6e6dd]">
                      {formatInvMoney(r.currentTotal, activeCurrency)}
                    </td>
                    <td
                      className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                        r.returnPct === null
                          ? 'text-[#6f8c7d]'
                          : r.returnPct >= 0
                            ? 'text-[#5ee0a4]'
                            : 'text-rose-400'
                      }`}
                    >
                      {formatPctSigned(r.returnPct)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl bg-[#081711] border border-[#142e22] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#142e22]">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">
              Histórico Mensal (clique para selecionar)
            </h2>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#06120d] border-b border-[#142e22] text-[#8ea89a]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Mês</th>
                  <th className="py-2.5 px-3 font-medium text-right">Patrimônio</th>
                  <th className="py-2.5 px-3 font-medium text-right">Fluxo</th>
                  <th className="py-2.5 px-3 font-medium text-right">Ganho</th>
                  <th className="py-2.5 px-4 font-medium text-right">Rent. %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#10261c]">
                {[...visibleSeries].reverse().map((p) => {
                  const isSelected = p.month === activeMonth;
                  return (
                    <tr
                      key={p.month}
                      onClick={() => setSelectedMonth(p.month)}
                      className={`cursor-pointer transition-colors ${
                        isSelected ? 'bg-[#0e2d1f]' : 'hover:bg-[#0d2219]/60'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-medium text-[#f0f7f3]">
                        {formatMonthLabel(p.month)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#e6efe9]">
                        {formatInvMoney(p.netTotal, activeCurrency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#c9a84c]">
                        {formatInvMoney(p.netFlow, activeCurrency)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums ${
                          p.monthGainBrl === null
                            ? 'text-[#6f8c7d]'
                            : p.monthGainBrl >= 0
                              ? 'text-[#5ee0a4]'
                              : 'text-rose-400'
                        }`}
                      >
                        {p.monthGainBrl !== null
                          ? formatInvMoney(p.monthGainBrl, activeCurrency)
                          : '—'}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-medium ${
                          p.monthReturnPct === null
                            ? 'text-[#6f8c7d]'
                            : p.monthReturnPct >= 0
                              ? 'text-[#5ee0a4]'
                              : 'text-rose-400'
                        }`}
                      >
                        {formatPctSigned(p.monthReturnPct)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Assets Detail Table */}
      {currentPoint && (
        <div className="rounded-xl bg-[#081711] border border-[#142e22] overflow-hidden">
          <div className="px-4 py-3 border-b border-[#142e22] flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">
              Posição Detalhada dos Ativos ({displayedAssets.length})
            </h2>
            <select
              aria-label="Filtrar ativos por classe"
              value={classFilter}
              onChange={(e) => setClassFilter(e.target.value)}
              className="px-3 py-1.5 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#e6efe9]"
            >
              <option value="ALL">Todas as classes</option>
              {INV_CLASS_ORDER.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="bg-[#06120d] border-b border-[#142e22] text-[#8ea89a]">
                <tr>
                  <th className="py-2.5 px-4 font-medium">Ativo</th>
                  <th className="py-2.5 px-3 font-medium">Classe · Corretora</th>
                  <th className="py-2.5 px-3 font-medium text-right">Qtd</th>
                  <th className="py-2.5 px-3 font-medium text-right">Preço</th>
                  <th className="py-2.5 px-3 font-medium text-right">Saldo Líquido</th>
                  <th className="py-2.5 px-3 font-medium text-right">Mês %</th>
                  <th className="py-2.5 px-4 font-medium text-right">Fluxo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#10261c]">
                {displayedAssets.map((a) => {
                  const analytics = computeAssetAnalytics(
                    investments,
                    a,
                    currentPoint.month,
                    brokerFilter,
                    activeCurrency
                  );
                  return (
                    <tr key={`${a.broker}_${a.id}`} className="hover:bg-[#0d2219]/50">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-[#f0f7f3]">{a.name}</div>
                        {a.code && <div className="text-[11px] text-[#6f8c7d]">{a.code}</div>}
                      </td>
                      <td className="py-2.5 px-3 text-[#9bb5a7] whitespace-nowrap">
                        {a.assetClass} · {a.broker}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#c7dbd0]">
                        {formatQty(a.quantity)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#c7dbd0]">
                        {formatPrice(a.price ?? a.unitPrice, activeCurrency)}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-[#f0f7f3]">
                        {formatInvMoney(a.netValue, activeCurrency)}
                      </td>
                      <td
                        className={`py-2.5 px-3 text-right font-mono tabular-nums font-medium ${
                          analytics.monthReturnPct === null
                            ? 'text-[#6f8c7d]'
                            : analytics.monthReturnPct >= 0
                              ? 'text-[#5ee0a4]'
                              : 'text-rose-400'
                        }`}
                      >
                        {formatPctSigned(analytics.monthReturnPct)}
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenAssetFlow({
                              month: currentPoint.month,
                              broker: a.broker,
                              assetId: a.id,
                              assetName: a.name,
                              currentFlow: Number(a.manualFlow) || 0,
                            })
                          }
                          title="Informar aporte/resgate pontual neste ativo"
                          aria-label={`Ajustar fluxo de ${a.name}`}
                          className={`inline-flex items-center gap-1 px-2 py-1 rounded-md border text-[11px] transition-colors ${
                            a.manualFlow
                              ? 'border-[#5c4314] text-[#f3cf7a] bg-[#1c1608]'
                              : 'border-[#183829] text-[#8ea89a] hover:text-[#e6efe9]'
                          }`}
                        >
                          <SlidersHorizontal className="w-3 h-3" aria-hidden="true" />
                          <span>{a.manualFlow ? formatInvMoney(a.manualFlow, activeCurrency) : 'Ajustar'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
