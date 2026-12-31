import { useMemo, useState } from 'react';
import type { ChartConfiguration } from 'chart.js';
import { Sparkles, UploadCloud } from 'lucide-react';
import { CHART_COLORS } from '../constants/finance';
import type { DateMode, Transaction } from '../types/finance';
import { formatBRL, formatMonthLabel } from '../utils/formatters';
import { ChartCanvas } from './ChartCanvas';

interface DashboardTabProps {
  transactions: Transaction[];
  dateMode: DateMode;
  onDateModeChange: (mode: DateMode) => void;
  onOpenAiModal: () => void;
  onNavigateImport: () => void;
}

export function DashboardTab({
  transactions,
  dateMode,
  onDateModeChange,
  onOpenAiModal,
  onNavigateImport,
}: DashboardTabProps) {
  const getTxMonth = (t: Transaction) =>
    dateMode === 'compra' ? t.date.slice(0, 7) : t.billingMonth || t.date.slice(0, 7);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach((t) => {
      const m = getTxMonth(t);
      if (m && /^\d{4}-\d{2}$/.test(m)) set.add(m);
    });
    return Array.from(set).sort();
  }, [transactions, dateMode]);

  const availableYears = useMemo(() => {
    const set = new Set<string>();
    availableMonths.forEach((m) => set.add(m.slice(0, 4)));
    return Array.from(set).sort().reverse();
  }, [availableMonths]);

  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [selectedMonth, setSelectedMonth] = useState<string>('ALL');

  const effectiveYear =
    selectedYear !== 'ALL' && !availableYears.includes(selectedYear)
      ? 'ALL'
      : selectedYear;

  const yearMonths = useMemo(
    () =>
      effectiveYear === 'ALL'
        ? availableMonths
        : availableMonths.filter((m) => m.startsWith(effectiveYear)),
    [availableMonths, effectiveYear]
  );

  const effectiveMonth =
    selectedMonth !== 'ALL' && !yearMonths.includes(selectedMonth)
      ? 'ALL'
      : selectedMonth;

  const filteredTx = useMemo(() => {
    return transactions.filter((t) => {
      const m = getTxMonth(t);
      if (effectiveYear !== 'ALL' && !m.startsWith(effectiveYear)) return false;
      if (effectiveMonth !== 'ALL' && m !== effectiveMonth) return false;
      return true;
    });
  }, [transactions, dateMode, effectiveYear, effectiveMonth]);

  const stats = useMemo(() => {
    let receitas = 0;
    let despesasBrutas = 0;
    let pixRecebido = 0;
    let aportesInv = 0;
    let resgatesInv = 0;
    let pagamentosFatura = 0;
    let transfInternas = 0;
    const catTotals: Record<string, number> = {};

    for (const t of filteredTx) {
      if (t.type === 'receita') receitas += t.amount;
      else if (t.type === 'despesa') {
        despesasBrutas += t.amount;
        catTotals[t.category] = (catTotals[t.category] || 0) + t.amount;
      } else if (t.type === 'pix_recebido') {
        pixRecebido += t.amount;
      } else if (t.type === 'aporte_investimento') {
        aportesInv += Math.abs(t.amount);
      } else if (t.type === 'resgate_investimento') {
        resgatesInv += Math.abs(t.amount);
      } else if (t.type === 'pagamento_fatura') {
        pagamentosFatura += Math.abs(t.amount);
      } else if (t.type === 'transferencia_interna') {
        transfInternas += Math.abs(t.amount);
      }
    }

    const despesasLiquidas = Math.max(0, despesasBrutas - pixRecebido);
    const saldo = receitas - despesasLiquidas;
    const taxaPoupanca = receitas > 0 ? (saldo / receitas) * 100 : 0;

    const categoryEntries = Object.entries(catTotals)
      .filter(([, val]) => val > 0.01)
      .sort((a, b) => b[1] - a[1]);

    return {
      receitas,
      despesasBrutas,
      pixRecebido,
      despesasLiquidas,
      saldo,
      taxaPoupanca,
      aportesInv,
      resgatesInv,
      pagamentosFatura,
      transfInternas,
      categoryEntries,
    };
  }, [filteredTx]);

  const uncategorizedCount = useMemo(
    () =>
      transactions.filter((t) => t.type === 'despesa' && (!t.category || t.category === 'Outros'))
        .length,
    [transactions]
  );

  // Category Doughnut Chart Config
  const categoryChartConfig = useMemo<ChartConfiguration>(() => {
    const labels = stats.categoryEntries.map(([c]) => c);
    const values = stats.categoryEntries.map(([, v]) => Number(v.toFixed(2)));
    return {
      type: 'doughnut',
      data: {
        labels,
        datasets: [
          {
            data: values,
            backgroundColor: labels.map((_, i) => CHART_COLORS[i % CHART_COLORS.length]),
            borderColor: '#081711',
            borderWidth: 2,
          },
        ],
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        cutout: '68%',
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: '#06120d',
            borderColor: '#1a3a2b',
            borderWidth: 1,
            titleColor: '#f0f7f3',
            bodyColor: '#c7dbd0',
            callbacks: {
              label: (ctx) => ` ${ctx.label}: ${formatBRL(Number(ctx.raw) || 0)}`,
            },
          },
        },
      },
    };
  }, [stats.categoryEntries]);

  // Monthly Evolution Chart Config
  const monthlyChartConfig = useMemo<ChartConfiguration>(() => {
    const months = yearMonths;
    const recArr: number[] = [];
    const despArr: number[] = [];
    const mapRec: Record<string, number> = {};
    const mapDesp: Record<string, number> = {};
    const mapPix: Record<string, number> = {};

    transactions.forEach((t) => {
      const m = getTxMonth(t);
      if (effectiveYear !== 'ALL' && !m.startsWith(effectiveYear)) return;
      if (t.type === 'receita') mapRec[m] = (mapRec[m] || 0) + t.amount;
      else if (t.type === 'despesa') mapDesp[m] = (mapDesp[m] || 0) + t.amount;
      else if (t.type === 'pix_recebido') mapPix[m] = (mapPix[m] || 0) + t.amount;
    });

    months.forEach((m) => {
      recArr.push(Number((mapRec[m] || 0).toFixed(2)));
      despArr.push(Number(Math.max(0, (mapDesp[m] || 0) - (mapPix[m] || 0)).toFixed(2)));
    });

    return {
      type: 'bar',
      data: {
        labels: months.map(formatMonthLabel),
        datasets: [
          {
            label: 'Receitas',
            data: recArr,
            backgroundColor: '#007a49',
            borderRadius: 4,
            maxBarThickness: 28,
          },
          {
            label: 'Despesas Líquidas',
            data: despArr,
            backgroundColor: '#c9a84c',
            borderRadius: 4,
            maxBarThickness: 28,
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
              callback: (v) => `R$ ${Number(v).toLocaleString('pt-BR')}`,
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
              label: (ctx) => ` ${ctx.dataset.label}: ${formatBRL(Number(ctx.raw) || 0)}`,
            },
          },
        },
      },
    };
  }, [transactions, dateMode, yearMonths, effectiveYear]);

  if (transactions.length === 0) {
    return (
      <section className="py-16 px-6 rounded-xl bg-[#081711] border border-[#142e22] text-center max-w-2xl mx-auto">
        <UploadCloud className="w-10 h-10 text-[#2fa06e] mx-auto mb-4" aria-hidden="true" />
        <h1 className="text-xl font-semibold text-[#f0f7f3]">
          Comece importando seus extratos e faturas
        </h1>
        <p className="text-sm text-[#8ea89a] mt-2 leading-relaxed max-w-md mx-auto">
          Suporte automático para Conta Corrente Itaú, Fatura Cartão Itaú, Fatura Cartão BTG e
          planilhas CSV/Excel, com deduplicação inteligente e categorização por IA.
        </p>
        <div className="mt-6 flex items-center justify-center gap-3">
          <button
            type="button"
            onClick={onNavigateImport}
            className="px-5 py-2.5 rounded-lg bg-[#006039] hover:bg-[#007a49] text-white text-xs font-semibold transition-colors"
          >
            Importar Extratos
          </button>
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
            Visão Geral de Despesas
          </h1>
          <p className="text-xs sm:text-sm text-[#8ea89a] mt-0.5">
            {effectiveMonth === 'ALL'
              ? effectiveYear === 'ALL'
                ? 'Todo o período importado'
                : `Consolidado de ${effectiveYear}`
              : formatMonthLabel(effectiveMonth)}{' '}
            · {filteredTx.length} lançamento(s)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Date Mode Segmented Control */}
          <div
            role="group"
            aria-label="Critério de data"
            className="inline-flex items-center p-1 rounded-lg bg-[#081711] border border-[#142e22]"
          >
            <button
              type="button"
              onClick={() => onDateModeChange('competencia')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                dateMode === 'competencia'
                  ? 'bg-[#006039] text-white'
                  : 'text-[#8ea89a] hover:text-[#e6efe9]'
              }`}
            >
              Mês da Fatura
            </button>
            <button
              type="button"
              onClick={() => onDateModeChange('compra')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap transition-colors ${
                dateMode === 'compra'
                  ? 'bg-[#006039] text-white'
                  : 'text-[#8ea89a] hover:text-[#e6efe9]'
              }`}
            >
              Data da Compra
            </button>
          </div>

          <select
            aria-label="Filtrar por ano"
            value={effectiveYear}
            onChange={(e) => {
              setSelectedYear(e.target.value);
              setSelectedMonth('ALL');
            }}
            className="px-3 py-2 rounded-lg bg-[#081711] border border-[#142e22] text-xs font-medium text-[#e6efe9] focus:outline-none focus:border-[#2fa06e]"
          >
            <option value="ALL">Todos os anos</option>
            {availableYears.map((y) => (
              <option key={y} value={y}>
                {y}
              </option>
            ))}
          </select>

          <select
            aria-label="Filtrar por mês"
            value={effectiveMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            className="px-3 py-2 rounded-lg bg-[#081711] border border-[#142e22] text-xs font-medium text-[#e6efe9] focus:outline-none focus:border-[#2fa06e]"
          >
            <option value="ALL">Todos os meses</option>
            {yearMonths.map((m) => (
              <option key={m} value={m}>
                {formatMonthLabel(m)}
              </option>
            ))}
          </select>

          {uncategorizedCount > 0 && (
            <button
              type="button"
              onClick={onOpenAiModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0b2419] hover:bg-[#103324] border border-[#1c4f37] text-[#7ed9ae] text-xs font-semibold whitespace-nowrap transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Categorizar {uncategorizedCount} com IA</span>
            </button>
          )}
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22]">
          <p className="text-xs text-[#8ea89a]">Receitas</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-[#5ee0a4] mt-2">
            {formatBRL(stats.receitas)}
          </p>
          <p className="text-xs text-[#6f8c7d] mt-1.5">Salários e entradas confirmadas</p>
        </div>

        <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22]">
          <p className="text-xs text-[#8ea89a]">Despesas Líquidas</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-[#f0f7f3] mt-2">
            {formatBRL(stats.despesasLiquidas)}
          </p>
          <p className="text-xs text-[#6f8c7d] mt-1.5 tabular-nums">
            {stats.pixRecebido > 0
              ? `Bruto ${formatBRL(stats.despesasBrutas)} · PIX -${formatBRL(stats.pixRecebido)}`
              : 'Cartões e conta corrente'}
          </p>
        </div>

        <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22]">
          <p className="text-xs text-[#8ea89a]">Saldo do Período</p>
          <p
            className={`text-2xl font-semibold font-mono tabular-nums mt-2 ${
              stats.saldo >= 0 ? 'text-[#5ee0a4]' : 'text-rose-400'
            }`}
          >
            {formatBRL(stats.saldo)}
          </p>
          <p className="text-xs text-[#6f8c7d] mt-1.5 tabular-nums">
            Taxa de poupança: {stats.taxaPoupanca.toFixed(1)}%
          </p>
        </div>

        <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22]">
          <p className="text-xs text-[#8ea89a]">Aportes em Investimentos</p>
          <p className="text-2xl font-semibold font-mono tabular-nums text-[#c9a84c] mt-2">
            {formatBRL(stats.aportesInv)}
          </p>
          <p className="text-xs text-[#6f8c7d] mt-1.5 tabular-nums">
            Resgates: {formatBRL(stats.resgatesInv)}
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
        {/* Categories Breakdown */}
        <div className="lg:col-span-5 p-5 rounded-xl bg-[#081711] border border-[#142e22] flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">Despesas por Categoria</h2>
            <span className="text-xs font-mono tabular-nums text-[#8ea89a]">
              {formatBRL(stats.despesasBrutas)}
            </span>
          </div>

          {stats.categoryEntries.length > 0 ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center flex-1">
              <div className="h-52">
                <ChartCanvas
                  config={categoryChartConfig}
                  ariaLabel="Gráfico de rosca de despesas por categoria"
                />
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {stats.categoryEntries.map(([cat, val], idx) => {
                  const pct =
                    stats.despesasBrutas > 0 ? (val / stats.despesasBrutas) * 100 : 0;
                  return (
                    <div key={cat} className="flex items-center justify-between gap-2 text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          aria-hidden="true"
                          className="w-2.5 h-2.5 rounded-xs shrink-0"
                          style={{
                            backgroundColor: CHART_COLORS[idx % CHART_COLORS.length],
                          }}
                        />
                        <span className="text-[#d6e6dd] truncate">{cat}</span>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <span className="text-[#f0f7f3]">{formatBRL(val)}</span>
                        <span className="text-[#6f8c7d] ml-1.5">{pct.toFixed(0)}%</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-[#789485] py-12 text-center">
              Nenhuma despesa registrada neste período.
            </p>
          )}
        </div>

        {/* Monthly Evolution */}
        <div className="lg:col-span-7 p-5 rounded-xl bg-[#081711] border border-[#142e22] flex flex-col">
          <div className="flex items-center justify-between mb-4">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">Evolução Mensal</h2>
            <span className="text-xs text-[#8ea89a]">Receitas vs. Despesas Líquidas</span>
          </div>
          <div className="h-64 flex-1">
            <ChartCanvas
              config={monthlyChartConfig}
              ariaLabel="Gráfico de barras de receitas e despesas mensais"
            />
          </div>
        </div>
      </div>

      {/* Transparency Line */}
      <div className="px-4 py-3 rounded-lg bg-[#081711] border border-[#142e22] text-xs text-[#8ea89a] flex flex-wrap items-center gap-x-4 gap-y-1">
        <span>
          Transparência contábil: pagamentos de fatura ({formatBRL(stats.pagamentosFatura)}) e
          transferências internas ({formatBRL(stats.transfInternas)}) não são duplicados nas
          despesas.
        </span>
      </div>
    </section>
  );
}
