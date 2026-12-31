import { Cloud, CloudOff, Plus, RefreshCw, AlertCircle } from 'lucide-react';
import type { AppTab, CloudSyncStatus } from '../types/finance';

interface TopBarProps {
  activeTab: AppTab;
  onSelectTab: (tab: AppTab) => void;
  cloudStatus: CloudSyncStatus;
  onOpenAuth: () => void;
  onOpenManual: () => void;
}

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'dashboard', label: 'Despesas' },
  { id: 'transactions', label: 'Lançamentos' },
  { id: 'import', label: 'Importar & Regras' },
  { id: 'investments', label: 'Patrimônio' },
];

export function TopBar({
  activeTab,
  onSelectTab,
  cloudStatus,
  onOpenAuth,
  onOpenManual,
}: TopBarProps) {
  const cloudLabel =
    cloudStatus === 'synced'
      ? 'Nuvem'
      : cloudStatus === 'syncing'
        ? 'Salvando...'
        : cloudStatus === 'error'
          ? 'Erro sync'
          : 'Entrar';

  const CloudIcon =
    cloudStatus === 'synced'
      ? Cloud
      : cloudStatus === 'syncing'
        ? RefreshCw
        : cloudStatus === 'error'
          ? AlertCircle
          : CloudOff;

  return (
    <header className="sticky top-0 z-30 bg-[#050d0a]/95 backdrop-blur-md border-b border-[#142c21]">
      <div className="max-w-[1360px] mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-6">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => onSelectTab('dashboard')}
          className="text-base sm:text-lg font-bold tracking-tight text-[#f0f7f3] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-[#2fa06e] rounded"
        >
          GGG <span className="text-[#c9a84c] font-semibold">Financials</span>
        </button>

        {/* Zone 2: Primary Navigation */}
        <nav
          aria-label="Navegação principal"
          className="hidden md:flex items-center gap-7 text-sm font-medium"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-5 whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#2fa06e] ${
                  isActive
                    ? 'text-[#f0f7f3]'
                    : 'text-[#8ea89a] hover:text-[#d6e6dd]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute left-0 right-0 bottom-0 h-0.5 bg-[#007a49]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Cloud Account + Primary CTA */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={onOpenAuth}
            aria-label={`Conta e sincronização em nuvem: ${cloudLabel}`}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-[#2fa06e] ${
              cloudStatus === 'synced'
                ? 'bg-[#0a2117] border-[#1c4f37] text-[#7ed9ae] hover:bg-[#0f2e20]'
                : cloudStatus === 'syncing'
                  ? 'bg-[#1c1608] border-[#5c4314] text-[#f3cf7a]'
                  : cloudStatus === 'error'
                    ? 'bg-[#220c10] border-[#66202d] text-[#fda4af]'
                    : 'bg-[#091711] border-[#173326] text-[#a3bfb0] hover:text-[#f0f7f3] hover:border-[#24523d]'
            }`}
          >
            <CloudIcon
              className={`w-3.5 h-3.5 ${cloudStatus === 'syncing' ? 'animate-spin' : ''}`}
              aria-hidden="true"
            />
            <span>{cloudLabel}</span>
          </button>

          <button
            type="button"
            onClick={onOpenManual}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] text-white text-xs font-semibold whitespace-nowrap shrink-0 transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2fa06e]"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Novo Gasto</span>
          </button>
        </div>
      </div>

      {/* Mobile Navigation Strip (compact, single-line horizontal scroll) */}
      <nav
        aria-label="Navegação móvel"
        className="md:hidden flex items-center gap-1 px-3 py-1.5 border-t border-[#142c21] overflow-x-auto"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`px-3 py-1.5 rounded-md text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                isActive
                  ? 'bg-[#0f291d] text-[#f0f7f3]'
                  : 'text-[#8ea89a] hover:text-[#e6efe9]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
