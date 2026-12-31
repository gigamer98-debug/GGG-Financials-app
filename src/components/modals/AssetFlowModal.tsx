import { useEffect, useState, type FormEvent } from 'react';
import type { BrokerName } from '../../types/finance';
import { formatMonthLabel } from '../../utils/formatters';
import { ModalShell } from './ModalShell';

export interface AssetFlowTarget {
  month: string;
  broker: BrokerName;
  assetId: string;
  assetName: string;
  currentFlow: number;
}

interface AssetFlowModalProps {
  target: AssetFlowTarget | null;
  onClose: () => void;
  onSave: (month: string, broker: BrokerName, assetId: string, flowValue: number) => void;
}

export function AssetFlowModal({ target, onClose, onSave }: AssetFlowModalProps) {
  const [valueStr, setValueStr] = useState('0');

  useEffect(() => {
    if (target) {
      setValueStr(String(target.currentFlow || 0));
    }
  }, [target]);

  if (!target) return null;

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const num = parseFloat(valueStr.replace(',', '.')) || 0;
    onSave(target.month, target.broker, target.assetId, num);
    onClose();
  };

  return (
    <ModalShell
      open={Boolean(target)}
      onClose={onClose}
      title="Ajuste de Fluxo Pontual no Ativo"
      subtitle={`${target.assetName} · ${target.broker} · ${formatMonthLabel(target.month)}`}
      maxWidthClass="max-w-md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-[#9bb5a7] leading-relaxed">
          Informe um valor positivo para aporte (compra) ou negativo para resgate (venda) neste
          ativo durante o mês. Isso ajusta o cálculo de rentabilidade individual.
        </p>

        <div>
          <label htmlFor="asset-flow-input" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
            Fluxo Líquido do Ativo (R$)
          </label>
          <input
            id="asset-flow-input"
            type="text"
            inputMode="decimal"
            value={valueStr}
            onChange={(e) => setValueStr(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm font-mono tabular-nums text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
          />
        </div>

        <div className="flex items-center justify-end gap-2.5 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#1a3a2b] text-xs font-medium text-[#b5cdc0] hover:text-white transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] text-white text-xs font-semibold transition-colors"
          >
            Salvar Ajuste
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
