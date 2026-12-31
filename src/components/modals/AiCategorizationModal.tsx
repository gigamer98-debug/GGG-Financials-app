import { useEffect, useRef, useState } from 'react';
import { Globe, Loader2, Sparkles, Square } from 'lucide-react';
import { AI_EXPENSE_CATEGORIES } from '../../constants/finance';
import {
  buildUserHistoryExamples,
  categorizeBatchWithAI,
  groupUncategorizedExpenses,
} from '../../services/aiService';
import type { AiCategorizationSuggestion, Transaction } from '../../types/finance';
import { formatBRL } from '../../utils/formatters';
import { ModalShell } from './ModalShell';

interface AiCategorizationModalProps {
  open: boolean;
  onClose: () => void;
  transactions: Transaction[];
  onApplySuggestions: (
    suggestions: AiCategorizationSuggestion[],
    saveAsRules: boolean
  ) => void;
}

export function AiCategorizationModal({
  open,
  onClose,
  transactions,
  onApplySuggestions,
}: AiCategorizationModalProps) {
  const [useSearch, setUseSearch] = useState(true);
  const [saveAsRules, setSaveAsRules] = useState(true);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState('');
  const [suggestions, setSuggestions] = useState<AiCategorizationSuggestion[]>([]);
  const abortRef = useRef<AbortController | null>(null);

  const uncategorizedGroups = groupUncategorizedExpenses(transactions);
  const totalUncatTx = uncategorizedGroups.reduce((s, g) => s + g.count, 0);

  useEffect(() => {
    if (!open && abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
      setRunning(false);
    }
  }, [open]);

  const handleRun = async () => {
    if (!uncategorizedGroups.length) return;
    setError('');
    setSuggestions([]);
    setRunning(true);

    const ctrl = new AbortController();
    abortRef.current = ctrl;

    const userExamples = buildUserHistoryExamples(transactions);
    const batchSize = 15;
    const accumulated: AiCategorizationSuggestion[] = [];
    setProgress({ done: 0, total: uncategorizedGroups.length });

    try {
      for (let i = 0; i < uncategorizedGroups.length; i += batchSize) {
        if (ctrl.signal.aborted) break;
        const chunk = uncategorizedGroups.slice(i, i + batchSize);
        const results = await categorizeBatchWithAI(chunk, userExamples, useSearch, ctrl.signal);

        chunk.forEach((group, localIdx) => {
          const match = results.find((r) => r.idx === localIdx);
          const category =
            match && AI_EXPENSE_CATEGORIES.includes(match.category)
              ? match.category
              : 'Outros';
          const confidence = match?.confidence || 'baixa';
          accumulated.push({
            key: group.key,
            sampleDesc: group.sampleDesc,
            txIds: group.txIds,
            count: group.count,
            totalAmount: group.totalAmount,
            merchant: match?.merchant || group.key,
            category,
            confidence,
            selected: category !== 'Outros' && confidence !== 'baixa',
          });
        });

        setSuggestions([...accumulated]);
        setProgress({
          done: Math.min(i + chunk.length, uncategorizedGroups.length),
          total: uncategorizedGroups.length,
        });
      }
    } catch (err) {
      if (!ctrl.signal.aborted) {
        setError(
          err instanceof Error
            ? err.message
            : 'Não foi possível concluir a categorização automática.'
        );
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  };

  const handleCancelRun = () => {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
    setRunning(false);
  };

  const selectedCount = suggestions.filter((s) => s.selected && s.category !== 'Outros').length;

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Categorização Inteligente com IA"
      subtitle="Analisa estabelecimentos truncados em 'Outros' diretamente no servidor"
      maxWidthClass="max-w-3xl"
    >
      <div className="space-y-4">
        {/* Controls Bar */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-3.5 rounded-lg bg-[#050d0a] border border-[#142e22]">
          <div className="space-y-1">
            <p className="text-sm font-medium text-[#f0f7f3] tabular-nums">
              {uncategorizedGroups.length} estabelecimento(s) único(s) · {totalUncatTx} lançamento(s) em Outros
            </p>
            <label className="inline-flex items-center gap-2 text-xs text-[#9bb5a7] cursor-pointer">
              <input
                type="checkbox"
                checked={useSearch}
                disabled={running}
                onChange={(e) => setUseSearch(e.target.checked)}
                className="rounded border-[#1d4231] bg-[#081711] accent-[#007a49]"
              />
              <Globe className="w-3.5 h-3.5 text-[#5ab88f]" aria-hidden="true" />
              <span>Pesquisar nomes desconhecidos na web (Google Search)</span>
            </label>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {running ? (
              <button
                type="button"
                onClick={handleCancelRun}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#be123c] hover:bg-[#e11d48] text-white text-xs font-semibold transition-colors"
              >
                <Square className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Interromper</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={uncategorizedGroups.length === 0}
                onClick={handleRun}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] disabled:opacity-40 text-white text-xs font-semibold transition-colors"
              >
                <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Analisar com IA</span>
              </button>
            )}
          </div>
        </div>

        {/* Progress */}
        {running && progress.total > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs text-[#9bb5a7]">
              <span className="inline-flex items-center gap-1.5">
                <Loader2 className="w-3.5 h-3.5 animate-spin text-[#2fa06e]" aria-hidden="true" />
                Classificando lotes...
              </span>
              <span className="font-mono tabular-nums">
                {progress.done} / {progress.total}
              </span>
            </div>
            <div className="h-1.5 rounded-full bg-[#10261c] overflow-hidden">
              <div
                className="h-full bg-[#007a49] transition-all duration-200"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 rounded-lg bg-rose-950/40 border border-rose-800/60 text-xs text-rose-200">
            {error}
          </div>
        )}

        {uncategorizedGroups.length === 0 && (
          <div className="py-10 text-center text-sm text-[#8ea89a]">
            Todas as despesas já estão categorizadas fora de &ldquo;Outros&rdquo;.
          </div>
        )}

        {suggestions.length > 0 && (
          <>
            <div className="border border-[#142e22] rounded-lg overflow-hidden">
              <div className="max-h-[42vh] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 bg-[#06120d] border-b border-[#142e22] text-[#8ea89a]">
                    <tr>
                      <th className="py-2.5 px-3 w-9">
                        <input
                          type="checkbox"
                          aria-label="Selecionar todas sugestões"
                          checked={suggestions.every((s) => s.selected)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setSuggestions((prev) =>
                              prev.map((s) => ({ ...s, selected: checked }))
                            );
                          }}
                          className="accent-[#007a49]"
                        />
                      </th>
                      <th className="py-2.5 px-3 font-medium">Lançamento / Estabelecimento</th>
                      <th className="py-2.5 px-3 font-medium">Categoria sugerida</th>
                      <th className="py-2.5 px-3 font-medium text-right">Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#10261c]">
                    {suggestions.map((s, idx) => (
                      <tr key={s.key} className="hover:bg-[#0c2017]/60">
                        <td className="py-2.5 px-3 align-top">
                          <input
                            type="checkbox"
                            aria-label={`Selecionar ${s.sampleDesc}`}
                            checked={s.selected}
                            onChange={(e) => {
                              const checked = e.target.checked;
                              setSuggestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, selected: checked } : item
                                )
                              );
                            }}
                            className="accent-[#007a49] mt-0.5"
                          />
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-medium text-[#e6efe9]">{s.sampleDesc}</div>
                          <div className="text-[11px] text-[#789485] mt-0.5">
                            {s.merchant} · Confiança: {s.confidence} · {s.count}x
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <select
                            aria-label={`Categoria para ${s.sampleDesc}`}
                            value={s.category}
                            onChange={(e) => {
                              const nextCat = e.target.value;
                              setSuggestions((prev) =>
                                prev.map((item, i) =>
                                  i === idx
                                    ? {
                                        ...item,
                                        category: nextCat,
                                        selected: nextCat !== 'Outros',
                                      }
                                    : item
                                )
                              );
                            }}
                            className="bg-[#050d0a] border border-[#1a3a2b] rounded-md px-2 py-1 text-xs text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
                          >
                            {AI_EXPENSE_CATEGORIES.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[#d6e6dd] whitespace-nowrap">
                          {formatBRL(s.totalAmount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-2">
              <label className="inline-flex items-center gap-2 text-xs text-[#9bb5a7] cursor-pointer">
                <input
                  type="checkbox"
                  checked={saveAsRules}
                  onChange={(e) => setSaveAsRules(e.target.checked)}
                  className="accent-[#007a49]"
                />
                <span>Criar regras automáticas para futuras importações</span>
              </label>

              <div className="flex items-center gap-2 justify-end">
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2 rounded-lg border border-[#1a3a2b] text-xs font-medium text-[#b5cdc0] hover:text-white transition-colors"
                >
                  Fechar
                </button>
                <button
                  type="button"
                  disabled={selectedCount === 0}
                  onClick={() => {
                    onApplySuggestions(
                      suggestions.filter((s) => s.selected && s.category !== 'Outros'),
                      saveAsRules
                    );
                    onClose();
                  }}
                  className="px-4 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] disabled:opacity-40 text-white text-xs font-semibold transition-colors"
                >
                  Aplicar {selectedCount} Sugestão(ões)
                </button>
              </div>
            </div>
          </>
        )}
      </div>
    </ModalShell>
  );
}
