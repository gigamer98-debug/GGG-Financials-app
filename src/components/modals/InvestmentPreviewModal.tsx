import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Copy, RefreshCw, Trash2 } from 'lucide-react';
import { applyFxRateToAssets } from '../../parsers/pdfInvestments';
import { fetchUsdBrlForMonth } from '../../services/fxService';
import type {
  BrokerName,
  InvestmentAsset,
  ParsedPdfInvestmentResult,
} from '../../types/finance';
import { formatBRL, formatQty, formatUSD } from '../../utils/formatters';
import { ModalShell } from './ModalShell';

interface InvestmentPreviewModalProps {
  pending: ParsedPdfInvestmentResult | null;
  onClose: () => void;
  onConfirm: (finalData: ParsedPdfInvestmentResult) => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export function InvestmentPreviewModal({
  pending,
  onClose,
  onConfirm,
  onNotify,
}: InvestmentPreviewModalProps) {
  const [month, setMonth] = useState('');
  const [broker, setBroker] = useState<BrokerName>('BTG');
  const [netFlowStr, setNetFlowStr] = useState('0');
  const [fxRateStr, setFxRateStr] = useState('1');
  const [fxSource, setFxSource] = useState('');
  const [loadingFx, setLoadingFx] = useState(false);
  const [assets, setAssets] = useState<InvestmentAsset[]>([]);
  const [showDebug, setShowDebug] = useState(false);

  useEffect(() => {
    if (!pending) return;
    setMonth(pending.month);
    setBroker(pending.broker);
    setNetFlowStr(String(pending.netFlow || 0));
    setFxRateStr(pending.currency === 'USD' ? pending.fxRate.toFixed(4) : '1');
    setFxSource(pending.fxSource || '');
    setAssets(pending.assets);
    setShowDebug(false);
  }, [pending]);

  if (!pending) return null;

  const isUsd = pending.currency === 'USD';
  const fxNum = isUsd ? Math.max(0.01, parseFloat(fxRateStr.replace(',', '.')) || 1) : 1;
  const convertedAssets: InvestmentAsset[] = isUsd
    ? (applyFxRateToAssets(assets, fxNum) as InvestmentAsset[])
    : assets;
  const totalBrl = convertedAssets.reduce((s, a) => s + (a.netValue || 0), 0);
  const totalUsd = isUsd
    ? convertedAssets.reduce((s, a) => s + (a.originalNetValue || 0), 0)
    : 0;

  const handleRefreshFx = async () => {
    if (!isUsd) return;
    setLoadingFx(true);
    try {
      const res = await fetchUsdBrlForMonth(month);
      setFxRateStr(res.rate.toFixed(4));
      setFxSource(res.source);
    } finally {
      setLoadingFx(false);
    }
  };

  const handleCopyDiagnostic = async () => {
    const text = pending.rfDebugLines.join('\n');
    try {
      await navigator.clipboard.writeText(text);
      onNotify('Diagnóstico do PDF copiado para a área de transferência.', 'success');
    } catch {
      setShowDebug(true);
      onNotify('Selecione e copie o texto abaixo manualmente.', 'info');
    }
  };

  const handleConfirm = () => {
    const netFlow = parseFloat(netFlowStr.replace(',', '.')) || 0;
    const summary = { ...(pending.summary || {}) };
    if (isUsd && summary.originalPrevNetTotal != null) {
      summary.prevNetTotal = Number((Number(summary.originalPrevNetTotal) * fxNum).toFixed(2));
    }
    onConfirm({
      ...pending,
      month,
      broker,
      netFlow,
      fxRate: fxNum,
      fxSource,
      assets: convertedAssets.map((a) => ({ ...a, broker })),
      summary,
    });
    onClose();
  };

  return (
    <ModalShell
      open={Boolean(pending)}
      onClose={onClose}
      title="Pré-visualização do Extrato de Investimentos"
      subtitle={`${pending.fileName} · ${isUsd ? 'Offshore (USD)' : 'Brasil (BRL)'}`}
      maxWidthClass="max-w-4xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label htmlFor="inv-prev-month" className="block text-xs text-[#8ea89a] mb-1">
              Mês de Referência
            </label>
            <input
              id="inv-prev-month"
              type="month"
              value={month}
              onChange={(e) => setMonth(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            />
          </div>

          <div>
            <label htmlFor="inv-prev-broker" className="block text-xs text-[#8ea89a] mb-1">
              Corretora
            </label>
            <select
              id="inv-prev-broker"
              value={broker}
              onChange={(e) => setBroker(e.target.value as BrokerName)}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            >
              <option value="BTG">BTG Pactual</option>
              <option value="Clear">Clear Corretora</option>
              <option value="Avenue">Avenue Securities</option>
            </select>
          </div>

          <div>
            <label htmlFor="inv-prev-flow" className="block text-xs text-[#8ea89a] mb-1">
              {isUsd ? 'Fluxo Líquido (US$)' : 'Fluxo Líquido (R$)'}
            </label>
            <input
              id="inv-prev-flow"
              type="text"
              inputMode="decimal"
              value={netFlowStr}
              onChange={(e) => setNetFlowStr(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs font-mono tabular-nums text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            />
          </div>

          {isUsd && (
            <div>
              <label htmlFor="inv-prev-fx" className="block text-xs text-[#8ea89a] mb-1">
                Câmbio USD → BRL
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  id="inv-prev-fx"
                  type="text"
                  inputMode="decimal"
                  value={fxRateStr}
                  onChange={(e) => setFxRateStr(e.target.value)}
                  className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs font-mono tabular-nums text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
                />
                <button
                  type="button"
                  onClick={handleRefreshFx}
                  disabled={loadingFx}
                  aria-label="Atualizar cotação PTAX"
                  className="p-2 rounded-lg bg-[#0c2218] border border-[#1a3a2b] text-[#7ed9ae] hover:bg-[#123324]"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${loadingFx ? 'animate-spin' : ''}`} aria-hidden="true" />
                </button>
              </div>
              {fxSource && <p className="text-[11px] text-[#789485] mt-1">{fxSource}</p>}
            </div>
          )}
        </div>

        {/* Summary Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 rounded-lg bg-[#050d0a] border border-[#142e22] text-xs">
          <div className="text-[#9bb5a7] tabular-nums">
            <strong className="text-[#f0f7f3]">{convertedAssets.length}</strong> ativo(s) encontrado(s)
          </div>
          <div className="flex items-center gap-4 font-mono tabular-nums">
            {isUsd && <span className="text-[#c9a84c] font-semibold">{formatUSD(totalUsd)}</span>}
            <span className="text-[#7ed9ae] font-semibold">{formatBRL(totalBrl)}</span>
          </div>
        </div>

        {pending.warnings.length > 0 && (
          <div className="p-3 rounded-lg bg-amber-950/40 border border-amber-800/50 text-xs text-amber-200 space-y-1">
            {pending.warnings.map((w, idx) => (
              <p key={idx}>{w}</p>
            ))}
          </div>
        )}

        {/* Assets Preview Table */}
        <div className="border border-[#142e22] rounded-lg overflow-hidden">
          <div className="max-h-[38vh] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 bg-[#06120d] border-b border-[#142e22] text-[#8ea89a]">
                <tr>
                  <th className="py-2.5 px-3 font-medium">Ativo</th>
                  <th className="py-2.5 px-3 font-medium">Classe</th>
                  <th className="py-2.5 px-3 font-medium text-right">Qtd</th>
                  <th className="py-2.5 px-3 font-medium text-right">Valor Líquido</th>
                  <th className="py-2.5 px-3 w-10" />
                </tr>
              </thead>
              <tbody className="divide-y divide-[#10261c]">
                {convertedAssets.map((a, idx) => (
                  <tr key={`${a.id}_${idx}`} className="hover:bg-[#0c2017]/50">
                    <td className="py-2 px-3">
                      <div className="font-medium text-[#e6efe9]">{a.name}</div>
                      {a.code && <div className="text-[11px] text-[#789485]">{a.code}</div>}
                    </td>
                    <td className="py-2 px-3 text-[#9bb5a7]">{a.assetClass}</td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[#b5cdc0]">
                      {formatQty(a.quantity)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-[#f0f7f3] font-medium">
                      {formatBRL(a.netValue)}
                    </td>
                    <td className="py-2 px-3 text-right">
                      <button
                        type="button"
                        aria-label={`Remover ${a.name}`}
                        onClick={() => setAssets((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-[#789485] hover:text-rose-400 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </td>
                  </tr>
                ))}
                {convertedAssets.length === 0 && (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-[#789485]">
                      Nenhum ativo encontrado neste PDF.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Inline Diagnostic Viewer (replaces window.prompt) */}
        {pending.rfDebugLines.length > 0 && (
          <div className="border border-[#142e22] rounded-lg bg-[#050d0a]">
            <div className="flex items-center justify-between px-3 py-2 text-xs">
              <button
                type="button"
                onClick={() => setShowDebug((v) => !v)}
                className="inline-flex items-center gap-1.5 text-[#8ea89a] hover:text-[#e6efe9]"
              >
                {showDebug ? (
                  <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
                )}
                <span>Diagnóstico de leitura do PDF ({pending.rfDebugLines.length} linhas)</span>
              </button>
              <button
                type="button"
                onClick={handleCopyDiagnostic}
                className="inline-flex items-center gap-1 text-[#5ab88f] hover:text-[#86e3b8]"
              >
                <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Copiar</span>
              </button>
            </div>
            {showDebug && (
              <textarea
                readOnly
                rows={7}
                value={pending.rfDebugLines.join('\n')}
                className="w-full p-3 border-t border-[#142e22] bg-[#040a07] text-[11px] font-mono text-[#9bb5a7] focus:outline-none"
              />
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#1a3a2b] text-xs font-medium text-[#b5cdc0] hover:text-white transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            disabled={convertedAssets.length === 0}
            onClick={handleConfirm}
            className="px-4 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] disabled:opacity-40 text-white text-xs font-semibold transition-colors"
          >
            Salvar Posição Mensal
          </button>
        </div>
      </div>
    </ModalShell>
  );
}
