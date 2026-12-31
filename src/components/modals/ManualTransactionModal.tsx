import { useState, type FormEvent } from 'react';
import { CATEGORIES } from '../../constants/finance';
import type { Transaction, TransactionType } from '../../types/finance';
import { hashStr, roundMoney, syncTypeWithCategory, uid } from '../../utils/formatters';
import { ModalShell } from './ModalShell';

interface ManualTransactionModalProps {
  open: boolean;
  onClose: () => void;
  onAddTransaction: (tx: Transaction) => void;
}

export function ManualTransactionModal({
  open,
  onClose,
  onAddTransaction,
}: ManualTransactionModalProps) {
  const today = new Date().toISOString().slice(0, 10);
  const [date, setDate] = useState(today);
  const [billingMonth, setBillingMonth] = useState(today.slice(0, 7));
  const [description, setDescription] = useState('');
  const [origin, setOrigin] = useState('Manual');
  const [type, setType] = useState<TransactionType>('despesa');
  const [category, setCategory] = useState('Alimentação');
  const [amountStr, setAmountStr] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const num = parseFloat(amountStr.replace(',', '.'));
    if (!description.trim()) {
      setError('Informe uma descrição.');
      return;
    }
    if (Number.isNaN(num) || num === 0) {
      setError('Informe um valor válido.');
      return;
    }

    const amount = roundMoney(
      type === 'transferencia_interna' || type === 'pix_recebido' ? num : Math.abs(num)
    );
    const bm = billingMonth || date.slice(0, 7);
    const tx: Transaction = {
      id: uid(),
      date,
      billingMonth: bm,
      description: description.trim(),
      origin,
      type,
      category,
      amount,
      hash: hashStr(`manual|${date}|${description.trim()}|${amount.toFixed(2)}|${Date.now()}`),
      manualCategory: true,
    };
    syncTypeWithCategory(tx);
    onAddTransaction(tx);
    setDescription('');
    setAmountStr('');
    onClose();
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Novo Lançamento Manual"
      subtitle="Registre uma despesa, receita ou movimentação avulsa"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="manual-date" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
              Data da Compra / Movimento
            </label>
            <input
              id="manual-date"
              type="date"
              required
              value={date}
              onChange={(e) => {
                setDate(e.target.value);
                if (e.target.value.length >= 7) setBillingMonth(e.target.value.slice(0, 7));
              }}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            />
          </div>
          <div>
            <label htmlFor="manual-bm" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
              Mês da Fatura (Competência)
            </label>
            <input
              id="manual-bm"
              type="month"
              required
              value={billingMonth}
              onChange={(e) => setBillingMonth(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="manual-desc" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
            Descrição
          </label>
          <input
            id="manual-desc"
            type="text"
            required
            placeholder="Ex.: Almoço, Mercado, Salário..."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm text-[#f0f7f3] placeholder:text-[#526e5f] focus:outline-none focus:border-[#2fa06e]"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="manual-origin" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
              Origem
            </label>
            <select
              id="manual-origin"
              value={origin}
              onChange={(e) => setOrigin(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            >
              <option value="Manual">Manual</option>
              <option value="Conta Itaú">Conta Itaú</option>
              <option value="Cartão Itaú">Cartão Itaú</option>
              <option value="Cartão BTG">Cartão BTG</option>
              <option value="Outros">Outros</option>
            </select>
          </div>
          <div>
            <label htmlFor="manual-type" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
              Tipo
            </label>
            <select
              id="manual-type"
              value={type}
              onChange={(e) => setType(e.target.value as TransactionType)}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            >
              <option value="despesa">Despesa</option>
              <option value="receita">Receita</option>
              <option value="pix_recebido">PIX Recebido (abate gasto)</option>
              <option value="aporte_investimento">Aporte Investimento</option>
              <option value="resgate_investimento">Resgate Investimento</option>
              <option value="pagamento_fatura">Pagamento de Fatura</option>
              <option value="transferencia_interna">Transferência Interna</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
          <div>
            <label htmlFor="manual-cat" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
              Categoria
            </label>
            <select
              id="manual-cat"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="manual-val" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
              Valor (R$)
            </label>
            <input
              id="manual-val"
              type="text"
              inputMode="decimal"
              required
              placeholder="0,00"
              value={amountStr}
              onChange={(e) => setAmountStr(e.target.value)}
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm font-mono tabular-nums text-[#f0f7f3] placeholder:text-[#526e5f] focus:outline-none focus:border-[#2fa06e]"
            />
          </div>
        </div>

        {error && <p className="text-xs text-rose-400">{error}</p>}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#1a3a2b] text-xs font-medium text-[#b5cdc0] hover:text-white hover:bg-[#10261c] transition-colors"
          >
            Cancelar
          </button>
          <button
            type="submit"
            className="px-4 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] text-white text-xs font-semibold transition-colors"
          >
            Salvar Lançamento
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
