import { useMemo, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Search,
  Sparkles,
  Trash2,
  Zap,
} from 'lucide-react';
import { CATEGORIES } from '../constants/finance';
import type { DateMode, Transaction, TransactionType } from '../types/finance';
import {
  formatBRL,
  formatDateBR,
  formatMonthLabel,
  normalizeText,
} from '../utils/formatters';

interface TransactionsTabProps {
  transactions: Transaction[];
  dateMode: DateMode;
  onUpdateType: (id: string, nextType: TransactionType) => void;
  onUpdateCategory: (id: string, nextCategory: string) => void;
  onQuickCreateRule: (tx: Transaction) => void;
  onDeleteTx: (id: string) => void;
  onOpenAiModal: () => void;
  onOpenManualModal: () => void;
}

const PAGE_SIZE = 50;

export function TransactionsTab({
  transactions,
  dateMode,
  onUpdateType,
  onUpdateCategory,
  onQuickCreateRule,
  onDeleteTx,
  onOpenAiModal,
  onOpenManualModal,
}: TransactionsTabProps) {
  const [search, setSearch] = useState('');
  const [originFilter, setOriginFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [monthFilter, setMonthFilter] = useState('ALL');
  const [page, setPage] = useState(1);

  const getTxMonth = (t: Transaction) =>
    dateMode === 'compra' ? t.date.slice(0, 7) : t.billingMonth || t.date.slice(0, 7);

  const availableMonths = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach((t) => {
      const m = getTxMonth(t);
      if (m) set.add(m);
    });
    return Array.from(set).sort().reverse();
  }, [transactions, dateMode]);

  const availableOrigins = useMemo(() => {
    const set = new Set<string>();
    transactions.forEach((t) => {
      if (t.origin) set.add(t.origin);
    });
    return Array.from(set).sort();
  }, [transactions]);

  const filtered = useMemo(() => {
    const q = normalizeText(search);
    return transactions
      .filter((t) => {
        if (originFilter !== 'ALL' && t.origin !== originFilter) return false;
        if (typeFilter !== 'ALL' && t.type !== typeFilter) return false;
        if (categoryFilter !== 'ALL' && t.category !== categoryFilter) return false;
        if (monthFilter !== 'ALL' && getTxMonth(t) !== monthFilter) return false;
        if (q) {
          const hay = normalizeText(`${t.description} ${t.category} ${t.origin}`);
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  }, [transactions, search, originFilter, typeFilter, categoryFilter, monthFilter, dateMode]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const pageItems = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filtered.slice(start, start + PAGE_SIZE);
  }, [filtered, safePage]);

  const filteredSum = useMemo(() => {
    if (typeFilter === 'despesa') {
      return filtered.reduce((s, t) => s + t.amount, 0);
    }
    if (typeFilter === 'receita' || typeFilter === 'pix_recebido') {
      return filtered.reduce((s, t) => s + t.amount, 0);
    }
    if (typeFilter === 'aporte_investimento' || typeFilter === 'resgate_investimento') {
      return filtered.reduce((s, t) => s + Math.abs(t.amount), 0);
    }
    return filtered.reduce((s, t) => {
      if (t.type === 'receita' || t.type === 'pix_recebido') return s + t.amount;
      if (t.type === 'despesa') return s - t.amount;
      return s;
    }, 0);
  }, [filtered, typeFilter]);

  const uncatCount = useMemo(
    () =>
      transactions.filter((t) => t.type === 'despesa' && (!t.category || t.category === 'Outros'))
        .length,
    [transactions]
  );

  const resetPage = () => setPage(1);

  return (
    <section className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold text-[#f0f7f3] tracking-tight">
            Lançamentos
          </h1>
          <p className="text-xs sm:text-sm text-[#8ea89a] mt-0.5 tabular-nums">
            {filtered.length} lançamento(s) filtrado(s) · Total:{' '}
            <span className="font-mono text-[#d6e6dd]">{formatBRL(filteredSum)}</span>
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          {uncatCount > 0 && (
            <button
              type="button"
              onClick={onOpenAiModal}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0b2419] hover:bg-[#103324] border border-[#1c4f37] text-[#7ed9ae] text-xs font-semibold transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Categorizar {uncatCount} com IA</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenManualModal}
            className="px-3.5 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] text-white text-xs font-semibold transition-colors"
          >
            Novo Lançamento
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5 p-3.5 rounded-xl bg-[#081711] border border-[#142e22]">
        <div className="relative lg:col-span-2">
          <Search
            className="w-3.5 h-3.5 text-[#6f8c7d] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none"
            aria-hidden="true"
          />
          <input
            type="search"
            aria-label="Buscar lançamentos"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              resetPage();
            }}
            placeholder="Buscar descrição, categoria..."
            className="w-full pl-8 pr-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#f0f7f3] placeholder:text-[#5b7868] focus:outline-none focus:border-[#2fa06e]"
          />
        </div>

        <select
          aria-label="Filtrar por mês"
          value={monthFilter}
          onChange={(e) => {
            setMonthFilter(e.target.value);
            resetPage();
          }}
          className="px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#e6efe9] focus:outline-none focus:border-[#2fa06e]"
        >
          <option value="ALL">Todos os meses</option>
          {availableMonths.map((m) => (
            <option key={m} value={m}>
              {formatMonthLabel(m)}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por origem"
          value={originFilter}
          onChange={(e) => {
            setOriginFilter(e.target.value);
            resetPage();
          }}
          className="px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#e6efe9] focus:outline-none focus:border-[#2fa06e]"
        >
          <option value="ALL">Todas as origens</option>
          {availableOrigins.map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
        </select>

        <select
          aria-label="Filtrar por tipo"
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            resetPage();
          }}
          className="px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#e6efe9] focus:outline-none focus:border-[#2fa06e]"
        >
          <option value="ALL">Todos os tipos</option>
          <option value="despesa">Despesa</option>
          <option value="receita">Receita</option>
          <option value="pix_recebido">PIX Recebido</option>
          <option value="aporte_investimento">Aporte Inv.</option>
          <option value="resgate_investimento">Resgate Inv.</option>
          <option value="pagamento_fatura">Pag. Fatura</option>
          <option value="transferencia_interna">Transf. Interna</option>
        </select>

        <select
          aria-label="Filtrar por categoria"
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            resetPage();
          }}
          className="px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#e6efe9] focus:outline-none focus:border-[#2fa06e]"
        >
          <option value="ALL">Todas as categorias</option>
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {/* Paginated Table */}
      <div className="rounded-xl bg-[#081711] border border-[#142e22] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-[#06120d] border-b border-[#142e22] text-[#8ea89a]">
              <tr>
                <th className="py-3 px-4 font-medium">Data</th>
                <th className="py-3 px-3 font-medium">Descrição</th>
                <th className="py-3 px-3 font-medium">Origem</th>
                <th className="py-3 px-3 font-medium">Tipo</th>
                <th className="py-3 px-3 font-medium">Categoria</th>
                <th className="py-3 px-3 font-medium text-right">Valor</th>
                <th className="py-3 px-4 font-medium text-right">Ação</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#10261c]">
              {pageItems.map((t) => {
                const valColor =
                  t.type === 'receita'
                    ? 'text-[#5ee0a4]'
                    : t.type === 'despesa'
                      ? 'text-rose-400'
                      : t.type === 'pix_recebido'
                        ? 'text-teal-300'
                        : t.type === 'aporte_investimento'
                          ? 'text-[#c9a84c]'
                          : t.type === 'resgate_investimento'
                            ? 'text-sky-400'
                            : 'text-[#a3bfb0]';

                const displayAmt =
                  t.type === 'aporte_investimento' || t.type === 'resgate_investimento'
                    ? formatBRL(Math.abs(t.amount))
                    : (t.type === 'pix_recebido' || t.type === 'transferencia_interna') &&
                        t.amount > 0
                      ? `+${formatBRL(t.amount)}`
                      : formatBRL(t.amount);

                return (
                  <tr key={t.id} className="hover:bg-[#0d2219]/60 transition-colors">
                    <td className="py-2.5 px-4 whitespace-nowrap">
                      <div className="font-mono tabular-nums text-[#e6efe9]">
                        {formatDateBR(t.date)}
                      </div>
                      <div className="text-[11px] text-[#6f8c7d]">
                        Comp: {formatMonthLabel(t.billingMonth)}
                      </div>
                    </td>

                    <td
                      className="py-2.5 px-3 text-[#e6efe9] font-medium max-w-[280px] truncate"
                      title={t.description}
                    >
                      {t.description}
                    </td>

                    <td className="py-2.5 px-3 whitespace-nowrap text-[#9bb5a7]">
                      {t.origin}
                    </td>

                    <td className="py-2.5 px-3">
                      <select
                        aria-label={`Tipo de ${t.description}`}
                        value={t.type}
                        onChange={(e) =>
                          onUpdateType(t.id, e.target.value as TransactionType)
                        }
                        className="bg-[#050d0a] border border-[#183829] rounded-md px-2 py-1 text-xs text-[#d6e6dd] focus:outline-none focus:border-[#2fa06e]"
                      >
                        <option value="despesa">Despesa</option>
                        <option value="receita">Receita</option>
                        <option value="pix_recebido">PIX Recebido</option>
                        <option value="aporte_investimento">Aporte Inv.</option>
                        <option value="resgate_investimento">Resgate Inv.</option>
                        <option value="pagamento_fatura">Pag. Fatura</option>
                        <option value="transferencia_interna">Transf. Interna</option>
                      </select>
                    </td>

                    <td className="py-2.5 px-3">
                      <div className="flex items-center gap-1.5">
                        <select
                          aria-label={`Categoria de ${t.description}`}
                          value={t.category}
                          onChange={(e) => onUpdateCategory(t.id, e.target.value)}
                          className="bg-[#050d0a] border border-[#183829] rounded-md px-2 py-1 text-xs text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
                        >
                          {CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => onQuickCreateRule(t)}
                          title="Criar regra automática para esta descrição"
                          aria-label={`Criar regra automática para ${t.description}`}
                          className="p-1.5 rounded-md text-[#8ea89a] hover:text-[#c9a84c] hover:bg-[#142e22] transition-colors"
                        >
                          <Zap className="w-3.5 h-3.5" aria-hidden="true" />
                        </button>
                      </div>
                    </td>

                    <td
                      className={`py-2.5 px-3 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${valColor}`}
                    >
                      {displayAmt}
                    </td>

                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => onDeleteTx(t.id)}
                        aria-label={`Excluir lançamento ${t.description}`}
                        className="p-1.5 rounded-md text-[#6f8c7d] hover:text-rose-400 hover:bg-rose-950/40 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                );
              })}

              {pageItems.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-sm text-[#789485]">
                    Nenhum lançamento encontrado para os filtros aplicados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination Controls */}
        {filtered.length > PAGE_SIZE && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-[#142e22] bg-[#06120d] text-xs text-[#8ea89a]">
            <span className="tabular-nums">
              Exibindo {(safePage - 1) * PAGE_SIZE + 1}–
              {Math.min(safePage * PAGE_SIZE, filtered.length)} de {filtered.length}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                aria-label="Página anterior"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#1a3a2b] text-[#c7dbd0] hover:bg-[#0f261b] disabled:opacity-40 transition-colors"
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Anterior</span>
              </button>
              <span className="font-mono tabular-nums px-1.5 text-[#e6efe9]">
                {safePage} / {totalPages}
              </span>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                aria-label="Próxima página"
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-[#1a3a2b] text-[#c7dbd0] hover:bg-[#0f261b] disabled:opacity-40 transition-colors"
              >
                <span>Próxima</span>
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
