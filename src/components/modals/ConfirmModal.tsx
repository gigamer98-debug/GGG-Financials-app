import { ModalShell } from './ModalShell';

interface ConfirmModalProps {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = 'Confirmar',
  danger = true,
  onConfirm,
  onCancel,
}: ConfirmModalProps) {
  return (
    <ModalShell open={open} onClose={onCancel} title={title} maxWidthClass="max-w-md">
      <p className="text-sm text-[#c7dbd0] leading-relaxed">{message}</p>
      <div className="flex items-center justify-end gap-2.5 mt-6">
        <button
          type="button"
          onClick={onCancel}
          className="px-4 py-2 rounded-lg border border-[#1a3a2b] text-xs font-medium text-[#b5cdc0] hover:text-white hover:bg-[#10261c] transition-colors"
        >
          Cancelar
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onCancel();
          }}
          className={`px-4 py-2 rounded-lg text-xs font-semibold text-white transition-colors ${
            danger
              ? 'bg-[#be123c] hover:bg-[#e11d48]'
              : 'bg-[#006039] hover:bg-[#007a49]'
          }`}
        >
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}
