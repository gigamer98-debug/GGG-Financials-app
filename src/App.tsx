import { useCallback, useEffect, useRef, useState } from 'react';
import type { User } from '@supabase/supabase-js';
import { DashboardTab } from './components/DashboardTab';
import { ImportRulesTab } from './components/ImportRulesTab';
import { InvestmentsTab } from './components/InvestmentsTab';
import { ToastContainer } from './components/ToastContainer';
import { TopBar } from './components/TopBar';
import { TransactionsTab } from './components/TransactionsTab';
import { AiCategorizationModal } from './components/modals/AiCategorizationModal';
import { AssetFlowModal, type AssetFlowTarget } from './components/modals/AssetFlowModal';
import { AuthSyncModal } from './components/modals/AuthSyncModal';
import { ConfirmModal } from './components/modals/ConfirmModal';
import { InvestmentPreviewModal } from './components/modals/InvestmentPreviewModal';
import { ManualTransactionModal } from './components/modals/ManualTransactionModal';
import { getDefaultRules } from './constants/finance';
import { applyFxRateToAssets, parseInvestmentPdf } from './parsers/pdfInvestments';
import {
  getSupabaseClient,
  loadLocalExpenses,
  loadLocalInvestments,
  normalizeExpensesState,
  normalizeInvestmentsState,
  performCloudSync,
  saveLocalExpenses,
  saveLocalInvestments,
} from './services/supabaseSync';
import type {
  AiCategorizationSuggestion,
  AppTab,
  BrokerName,
  CloudSyncStatus,
  DateMode,
  ExpensesState,
  InvestmentsState,
  ParsedBatch,
  ParsedPdfInvestmentResult,
  ToastMessage,
  Transaction,
  TransactionType,
  UploadRecord,
} from './types/finance';
import {
  categorizeTransaction,
  cleanDescriptionForRule,
  formatTypeLabel,
  normalizeText,
  syncTypeWithCategory,
  uid,
} from './utils/formatters';

interface ConfirmDialogState {
  title: string;
  message: string;
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => void;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('dashboard');
  const [dateMode, setDateMode] = useState<DateMode>('competencia');

  // Auth & Cloud Sync State
  const [cloudUser, setCloudUser] = useState<User | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>('logged_out');
  const [lastSyncAt, setLastSyncAt] = useState<string | null>(null);

  // Domain State (isolated per userId or guest)
  const [expenses, setExpenses] = useState<ExpensesState>(() => loadLocalExpenses(null));
  const [investments, setInvestments] = useState<InvestmentsState>(() =>
    loadLocalInvestments(null)
  );

  // Modals & Notifications
  const [manualOpen, setManualOpen] = useState(false);
  const [aiModalOpen, setAiModalOpen] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [pendingPdf, setPendingPdf] = useState<ParsedPdfInvestmentResult | null>(null);
  const [assetFlowTarget, setAssetFlowTarget] = useState<AssetFlowTarget | null>(null);
  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState | null>(null);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Refs for debounced cloud sync & beforeunload guard
  const syncTimerRef = useRef<number | null>(null);
  const hasPendingSyncRef = useRef(false);
  const latestExpensesRef = useRef(expenses);
  const latestInvestmentsRef = useRef(investments);
  const cloudUserRef = useRef<User | null>(cloudUser);

  latestExpensesRef.current = expenses;
  latestInvestmentsRef.current = investments;
  cloudUserRef.current = cloudUser;

  const notify = useCallback(
    (message: string, type: ToastMessage['type'] = 'info') => {
      const id = uid();
      setToasts((prev) => [...prev.slice(-3), { id, message, type }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    },
    []
  );

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Warn user if closing tab while a debounced cloud push is still pending
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasPendingSyncRef.current) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, []);

  const scheduleCloudPush = useCallback(
    (nextExp: ExpensesState, nextInv: InvestmentsState) => {
      const user = cloudUserRef.current;
      if (!user) return;
      hasPendingSyncRef.current = true;
      setCloudStatus('syncing');
      if (syncTimerRef.current !== null) {
        window.clearTimeout(syncTimerRef.current);
      }
      syncTimerRef.current = window.setTimeout(async () => {
        syncTimerRef.current = null;
        try {
          const res = await performCloudSync(user, nextExp, nextInv, 'push');
          hasPendingSyncRef.current = false;
          setLastSyncAt(res.updatedAt);
          setCloudStatus('synced');
        } catch (err) {
          hasPendingSyncRef.current = false;
          setCloudStatus('error');
          console.error('Erro ao sincronizar na nuvem:', err);
        }
      }, 1200);
    },
    []
  );

  const commitExpenses = useCallback(
    (updater: (prev: ExpensesState) => ExpensesState) => {
      setExpenses((prev) => {
        const next = updater(prev);
        const uidKey = cloudUserRef.current?.id ?? null;
        try {
          saveLocalExpenses(uidKey, next, true);
        } catch {
          notify('Erro ao salvar dados no navegador (limite de espaço).', 'error');
        }
        scheduleCloudPush(next, latestInvestmentsRef.current);
        return next;
      });
    },
    [notify, scheduleCloudPush]
  );

  const commitInvestments = useCallback(
    (updater: (prev: InvestmentsState) => InvestmentsState) => {
      setInvestments((prev) => {
        const next = updater(prev);
        const uidKey = cloudUserRef.current?.id ?? null;
        try {
          saveLocalInvestments(uidKey, next, true);
        } catch {
          notify('Erro ao salvar investimentos no navegador.', 'error');
        }
        scheduleCloudPush(latestExpensesRef.current, next);
        return next;
      });
    },
    [notify, scheduleCloudPush]
  );

  // Unified single auth listener (eliminates login double-sync & INITIAL_SESSION race)
  useEffect(() => {
    const client = getSupabaseClient();
    if (!client) {
      setCloudStatus('offline');
      return;
    }

    let mounted = true;
    let activeUserId: string | null = null;

    const { data: subscription } = client.auth.onAuthStateChange(
      async (event, session) => {
        if (!mounted) return;
        const user = session?.user ?? null;
        const nextId = user?.id ?? null;

        if (!user) {
          if (syncTimerRef.current !== null) {
            window.clearTimeout(syncTimerRef.current);
            syncTimerRef.current = null;
            hasPendingSyncRef.current = false;
          }
          activeUserId = null;
          setCloudUser(null);
          setLastSyncAt(null);
          setCloudStatus('logged_out');
          // Switch cleanly back to isolated guest namespace
          setExpenses(loadLocalExpenses(null));
          setInvestments(loadLocalInvestments(null));
          return;
        }

        setCloudUser(user);

        // Only trigger full auto-sync when entering a user session (initial load or new sign-in)
        if (
          nextId !== activeUserId ||
          event === 'SIGNED_IN' ||
          event === 'INITIAL_SESSION'
        ) {
          const isSwitch = nextId !== activeUserId;
          activeUserId = nextId;
          const userLocalExp = loadLocalExpenses(nextId);
          const userLocalInv = loadLocalInvestments(nextId);
          if (isSwitch) {
            setExpenses(userLocalExp);
            setInvestments(userLocalInv);
          }
          setCloudStatus('syncing');
          try {
            const res = await performCloudSync(user, userLocalExp, userLocalInv, 'auto');
            if (!mounted) return;
            setExpenses(res.expenses);
            setInvestments(res.investments);
            setLastSyncAt(res.updatedAt);
            setCloudStatus('synced');
            if (event === 'SIGNED_IN') {
              const msg =
                res.action === 'merged'
                  ? 'Conta conectada e dados mesclados com a nuvem.'
                  : res.action === 'pulled'
                    ? 'Dados restaurados da nuvem.'
                    : 'Conta conectada e sincronizada.';
              notify(msg, 'success');
            }
          } catch (err) {
            if (!mounted) return;
            setCloudStatus('error');
            console.error('Supabase auto-sync error:', err);
          }
        }
      }
    );

    return () => {
      mounted = false;
      subscription.subscription.unsubscribe();
    };
  }, [notify]);

  const handleSignIn = async (email: string, password: string) => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase não configurado.');
    const { error } = await client.auth.signInWithPassword({ email, password });
    if (error) throw error;
    // onAuthStateChange handles isolated load + single-flight sync cleanly
  };

  const handleSignUp = async (email: string, password: string): Promise<string | null> => {
    const client = getSupabaseClient();
    if (!client) throw new Error('Supabase não configurado.');
    const { data, error } = await client.auth.signUp({ email, password });
    if (error) throw error;
    if (!data.session) {
      return 'Conta criada! Verifique seu e-mail para confirmar o cadastro e depois faça login.';
    }
    return null;
  };

  const handleSignOut = async () => {
    const client = getSupabaseClient();
    if (!client) return;
    if (syncTimerRef.current !== null && cloudUserRef.current) {
      window.clearTimeout(syncTimerRef.current);
      syncTimerRef.current = null;
      try {
        await performCloudSync(
          cloudUserRef.current,
          latestExpensesRef.current,
          latestInvestmentsRef.current,
          'push'
        );
      } catch {
        // Proceed with sign out
      }
      hasPendingSyncRef.current = false;
    }
    await client.auth.signOut();
    notify('Você saiu da conta. Os dados foram isolados com segurança.', 'info');
  };

  const handleManualSync = async (mode: 'auto' | 'push' | 'pull') => {
    const user = cloudUserRef.current;
    if (!user) return;
    setCloudStatus('syncing');
    try {
      const res = await performCloudSync(
        user,
        latestExpensesRef.current,
        latestInvestmentsRef.current,
        mode
      );
      hasPendingSyncRef.current = false;
      setExpenses(res.expenses);
      setInvestments(res.investments);
      setLastSyncAt(res.updatedAt);
      setCloudStatus('synced');
      const labels = {
        pushed: 'Dados enviados para a nuvem.',
        pulled: 'Dados baixados da nuvem.',
        merged: 'Dados mesclados e sincronizados com sucesso.',
        noop: 'Tudo já está atualizado.',
      };
      notify(labels[res.action], 'success');
    } catch (err) {
      setCloudStatus('error');
      notify(
        `Erro na sincronização: ${err instanceof Error ? err.message : 'verifique a tabela no Supabase'}`,
        'error'
      );
    }
  };

  // --- Expenses Handlers ---
  const handleAddManualTransaction = (tx: Transaction) => {
    commitExpenses((prev) => ({
      ...prev,
      transactions: [tx, ...prev.transactions],
    }));
    notify('Lançamento adicionado com sucesso.', 'success');
  };

  const handleUpdateTxType = (id: string, nextType: TransactionType) => {
    commitExpenses((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) => {
        if (t.id !== id) return t;
        const nextCat =
          nextType === 'pagamento_fatura'
            ? 'Pagamento de Fatura'
            : nextType === 'transferencia_interna'
              ? 'Transferência Interna'
              : nextType === 'pix_recebido'
                ? 'PIX Recebido'
                : nextType === 'aporte_investimento'
                  ? 'Aporte Investimento'
                  : nextType === 'resgate_investimento'
                    ? 'Resgate Investimento'
                    : t.category;
        return { ...t, type: nextType, category: nextCat };
      }),
    }));
  };

  const handleUpdateTxCategory = (id: string, nextCategory: string) => {
    let typeChangedTo: TransactionType | null = null;
    commitExpenses((prev) => ({
      ...prev,
      transactions: prev.transactions.map((t) => {
        if (t.id !== id) return t;
        const copy: Transaction = { ...t, category: nextCategory, manualCategory: true };
        if (syncTypeWithCategory(copy)) {
          typeChangedTo = copy.type;
        }
        return copy;
      }),
    }));
    notify(
      typeChangedTo
        ? `Categoria alterada para "${nextCategory}" e tipo ajustado para "${formatTypeLabel(typeChangedTo)}".`
        : `Categoria alterada para "${nextCategory}".`,
      'success'
    );
  };

  const handleQuickCreateRule = (tx: Transaction) => {
    const keyword = cleanDescriptionForRule(tx.description);
    if (!keyword) {
      notify('Não foi possível extrair uma palavra-chave válida desta descrição.', 'warning');
      return;
    }
    handleAddRule(keyword, tx.category);
  };

  const handleDeleteTx = (id: string) => {
    commitExpenses((prev) => ({
      ...prev,
      transactions: prev.transactions.filter((t) => t.id !== id),
    }));
    notify('Lançamento excluído.', 'info');
  };

  const handleConfirmBatches = (batches: ParsedBatch[]) => {
    const nowIso = new Date().toISOString();
    let totalAdded = 0;
    const newUploads: UploadRecord[] = [];
    const newTxs: Transaction[] = [];

    for (const b of batches) {
      if (!b.processedItems.length) continue;
      const uploadId = uid();
      totalAdded += b.processedItems.length;
      newUploads.push({
        id: uploadId,
        fileName: b.fileName,
        formatLabel: b.formatLabel,
        origin: b.origin,
        billingMonth: b.billingMonth,
        isVariableMonth: b.isVariableMonth,
        uploadedAt: nowIso,
        addedCount: b.processedItems.length,
        duplicatesCount: b.duplicatesCount,
      });
      b.processedItems.forEach((it) => {
        newTxs.push({ ...it, uploadId });
      });
    }

    if (!totalAdded) {
      notify('Nenhum lançamento novo para importar (todos já existiam).', 'warning');
      return;
    }

    commitExpenses((prev) => ({
      ...prev,
      transactions: [...newTxs, ...prev.transactions],
      uploads: [...newUploads, ...prev.uploads],
    }));
    notify(`${totalAdded} lançamento(s) importado(s) com sucesso.`, 'success');
  };

  const handleDeleteUpload = (uploadId: string) => {
    const rec = expenses.uploads.find((u) => u.id === uploadId);
    setConfirmDialog({
      title: 'Desfazer importação',
      message: `Remover todos os lançamentos importados de "${rec?.fileName || 'arquivo'}"?`,
      confirmLabel: 'Remover Lançamentos',
      danger: true,
      onConfirm: () => {
        commitExpenses((prev) => ({
          ...prev,
          transactions: prev.transactions.filter((t) => t.uploadId !== uploadId),
          uploads: prev.uploads.filter((u) => u.id !== uploadId),
        }));
        notify('Importação desfeita com sucesso.', 'info');
      },
    });
  };

  const handleAddRule = (keyword: string, category: string) => {
    const clean = normalizeText(keyword);
    if (!clean) return;
    commitExpenses((prev) => {
      const exists = prev.rules.some((r) => normalizeText(r.keyword) === clean);
      const nextRules = exists
        ? prev.rules.map((r) =>
            normalizeText(r.keyword) === clean ? { ...r, category } : r
          )
        : [{ id: uid(), keyword: clean, category }, ...prev.rules];

      const nextTxs = prev.transactions.map((t) => {
        if (t.manualCategory) return t;
        const normDesc = normalizeText(t.description);
        const cleanDesc = cleanDescriptionForRule(t.description);
        if (normDesc.includes(clean) || (cleanDesc && cleanDesc.includes(clean))) {
          const updated: Transaction = { ...t, category };
          syncTypeWithCategory(updated);
          return updated;
        }
        return t;
      });
      return { ...prev, rules: nextRules, transactions: nextTxs };
    });
    notify(`Regra "${clean}" → ${category} salva e aplicada.`, 'success');
  };

  const handleDeleteRule = (id: string) => {
    commitExpenses((prev) => ({
      ...prev,
      rules: prev.rules.filter((r) => r.id !== id),
    }));
  };

  const handleReapplyRules = () => {
    let changed = 0;
    commitExpenses((prev) => {
      const nextTxs = prev.transactions.map((t) => {
        if (t.manualCategory) return t;
        const newCat = categorizeTransaction(t.description, t.type, prev.rules);
        if (newCat !== t.category) {
          changed++;
          const copy = { ...t, category: newCat };
          syncTypeWithCategory(copy);
          return copy;
        }
        return t;
      });
      return { ...prev, transactions: nextTxs };
    });
    notify(
      changed > 0
        ? `${changed} lançamento(s) recategorizado(s) pelas regras.`
        : 'Nenhuma alteração necessária.',
      'info'
    );
  };

  const handleApplyAiSuggestions = (
    suggestions: AiCategorizationSuggestion[],
    saveAsRules: boolean
  ) => {
    const txMap = new Map<string, string>();
    for (const s of suggestions) {
      s.txIds.forEach((id) => txMap.set(id, s.category));
    }

    commitExpenses((prev) => {
      const nextTxs = prev.transactions.map((t) => {
        const nextCat = txMap.get(t.id);
        if (!nextCat) return t;
        const copy: Transaction = { ...t, category: nextCat, manualCategory: true };
        syncTypeWithCategory(copy);
        return copy;
      });

      let nextRules = prev.rules;
      if (saveAsRules) {
        const existingKw = new Set(prev.rules.map((r) => normalizeText(r.keyword)));
        const additions = suggestions
          .filter((s) => s.key.length >= 3 && !existingKw.has(normalizeText(s.key)))
          .map((s) => ({ id: uid(), keyword: normalizeText(s.key), category: s.category }));
        nextRules = [...additions, ...prev.rules];
      }

      return { ...prev, transactions: nextTxs, rules: nextRules };
    });

    notify(
      `${txMap.size} lançamento(s) atualizado(s) com as sugestões da IA.`,
      'success'
    );
  };

  // --- Investments Handlers ---
  const handleUploadInvestmentPdf = async (file: File) => {
    if (!file.name.toLowerCase().endsWith('.pdf')) {
      notify('Selecione um arquivo PDF de extrato (BTG, Clear ou Avenue).', 'warning');
      return;
    }
    notify(`Lendo "${file.name}"...`, 'info');
    try {
      const buffer = await file.arrayBuffer();
      const parsed = await parseInvestmentPdf(buffer, file.name);
      setPendingPdf(parsed);
    } catch (err) {
      console.error('Erro ao ler PDF:', err);
      notify(
        `Erro ao processar PDF: ${err instanceof Error ? err.message : 'verifique o arquivo.'}`,
        'error'
      );
    }
  };

  const handleConfirmPdfImport = (finalData: ParsedPdfInvestmentResult) => {
    commitInvestments((prev) => {
      const existingMonth = prev.snapshots[finalData.month] || {
        month: finalData.month,
        brokers: {},
      };
      return {
        snapshots: {
          ...prev.snapshots,
          [finalData.month]: {
            month: finalData.month,
            brokers: {
              ...existingMonth.brokers,
              [finalData.broker]: {
                broker: finalData.broker,
                fileName: finalData.fileName,
                importedAt: new Date().toISOString(),
                currency: finalData.currency,
                fxRate: finalData.fxRate,
                fxSource: finalData.fxSource,
                netFlow: finalData.netFlow,
                assets: finalData.assets,
                summary: finalData.summary || {},
              },
            },
          },
        },
      };
    });
    notify(
      `Posição ${finalData.broker} (${finalData.month}) salva com ${finalData.assets.length} ativo(s).`,
      'success'
    );
    setActiveTab('investments');
  };

  const handleSaveAssetFlow = (
    month: string,
    broker: BrokerName,
    assetId: string,
    flowValue: number
  ) => {
    commitInvestments((prev) => {
      const snap = prev.snapshots[month];
      const bd = snap?.brokers?.[broker];
      if (!snap || !bd) return prev;
      return {
        snapshots: {
          ...prev.snapshots,
          [month]: {
            ...snap,
            brokers: {
              ...snap.brokers,
              [broker]: {
                ...bd,
                assets: bd.assets.map((a) =>
                  a.id === assetId ? { ...a, manualFlow: flowValue } : a
                ),
              },
            },
          },
        },
      };
    });
    notify('Ajuste de fluxo pontual salvo.', 'success');
  };

  const handleUpdateSnapshotField = (
    month: string,
    broker: BrokerName,
    field: 'fxRate' | 'netFlow',
    value: number
  ) => {
    commitInvestments((prev) => {
      const snap = prev.snapshots[month];
      const bd = snap?.brokers?.[broker];
      if (!snap || !bd) return prev;
      const nextBd = { ...bd, [field]: value };
      if (field === 'fxRate' && (bd.currency === 'USD' || broker === 'Avenue')) {
        nextBd.assets = applyFxRateToAssets(bd.assets, value);
        if (nextBd.summary?.originalPrevNetTotal != null) {
          nextBd.summary = {
            ...nextBd.summary,
            prevNetTotal: Number(
              (Number(nextBd.summary.originalPrevNetTotal) * value).toFixed(2)
            ),
          };
        }
      }
      return {
        snapshots: {
          ...prev.snapshots,
          [month]: {
            ...snap,
            brokers: { ...snap.brokers, [broker]: nextBd },
          },
        },
      };
    });
    notify('Snapshot atualizado.', 'success');
  };

  const handleDeleteSnapshot = (month: string, broker: BrokerName) => {
    setConfirmDialog({
      title: 'Remover snapshot de investimento',
      message: `Deseja remover a posição da corretora ${broker} referente a ${month}?`,
      confirmLabel: 'Remover',
      danger: true,
      onConfirm: () => {
        commitInvestments((prev) => {
          const snap = prev.snapshots[month];
          if (!snap) return prev;
          const nextBrokers = { ...snap.brokers };
          delete nextBrokers[broker];
          const nextSnapshots = { ...prev.snapshots };
          if (Object.keys(nextBrokers).length === 0) {
            delete nextSnapshots[month];
          } else {
            nextSnapshots[month] = { ...snap, brokers: nextBrokers };
          }
          return { snapshots: nextSnapshots };
        });
        notify(`Snapshot ${broker} (${month}) removido.`, 'info');
      },
    });
  };

  // --- Backup & Reset ---
  const handleExportBackup = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      transactions: expenses.transactions,
      rules: expenses.rules,
      uploads: expenses.uploads,
      investments,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ggg-financials-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    notify('Backup JSON exportado.', 'success');
  };

  const handleImportBackup = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '')) as Record<string, unknown>;
        if (!Array.isArray(parsed.transactions)) {
          throw new Error('Arquivo JSON não contém a lista de lançamentos esperada.');
        }
        const nextExp = normalizeExpensesState(parsed);
        commitExpenses(() => nextExp);
        if (parsed.investments && typeof parsed.investments === 'object') {
          const nextInv = normalizeInvestmentsState(parsed.investments);
          commitInvestments(() => nextInv);
        }
        notify('Backup restaurado com sucesso.', 'success');
      } catch (err) {
        notify(
          `Erro ao importar backup: ${err instanceof Error ? err.message : 'JSON inválido.'}`,
          'error'
        );
      }
    };
    reader.readAsText(file);
  };

  const handleResetAllData = () => {
    setConfirmDialog({
      title: 'Limpar todos os dados',
      message:
        'Esta ação remove todos os lançamentos, uploads e snapshots de investimentos desta conta. Deseja continuar?',
      confirmLabel: 'Limpar Tudo',
      danger: true,
      onConfirm: () => {
        commitExpenses(() => ({
          transactions: [],
          rules: getDefaultRules(),
          uploads: [],
          _schemaVersion: 3,
        }));
        commitInvestments(() => ({ snapshots: {} }));
        notify('Todos os dados foram limpos.', 'info');
      },
    });
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#050d0a] text-[#e6efe9]">
      <TopBar
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        cloudStatus={cloudStatus}
        onOpenAuth={() => setAuthModalOpen(true)}
        onOpenManual={() => setManualOpen(true)}
      />

      <main className="flex-1 max-w-[1360px] w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
        {activeTab === 'dashboard' && (
          <DashboardTab
            transactions={expenses.transactions}
            dateMode={dateMode}
            onDateModeChange={setDateMode}
            onOpenAiModal={() => setAiModalOpen(true)}
            onNavigateImport={() => setActiveTab('import')}
          />
        )}

        {activeTab === 'transactions' && (
          <TransactionsTab
            transactions={expenses.transactions}
            dateMode={dateMode}
            onUpdateType={handleUpdateTxType}
            onUpdateCategory={handleUpdateTxCategory}
            onQuickCreateRule={handleQuickCreateRule}
            onDeleteTx={handleDeleteTx}
            onOpenAiModal={() => setAiModalOpen(true)}
            onOpenManualModal={() => setManualOpen(true)}
          />
        )}

        {activeTab === 'import' && (
          <ImportRulesTab
            transactions={expenses.transactions}
            rules={expenses.rules}
            uploads={expenses.uploads}
            investments={investments}
            onConfirmBatches={handleConfirmBatches}
            onDeleteUpload={handleDeleteUpload}
            onUploadInvestmentPdf={handleUploadInvestmentPdf}
            onUpdateSnapshotField={handleUpdateSnapshotField}
            onDeleteSnapshot={handleDeleteSnapshot}
            onAddRule={handleAddRule}
            onDeleteRule={handleDeleteRule}
            onReapplyRules={handleReapplyRules}
            onExportBackup={handleExportBackup}
            onImportBackup={handleImportBackup}
            onResetAllData={handleResetAllData}
            onNotify={notify}
          />
        )}

        {activeTab === 'investments' && (
          <InvestmentsTab
            investments={investments}
            onUploadPdf={handleUploadInvestmentPdf}
            onOpenAssetFlow={(target) => setAssetFlowTarget(target)}
          />
        )}
      </main>

      <ManualTransactionModal
        open={manualOpen}
        onClose={() => setManualOpen(false)}
        onAddTransaction={handleAddManualTransaction}
      />

      <AiCategorizationModal
        open={aiModalOpen}
        onClose={() => setAiModalOpen(false)}
        transactions={expenses.transactions}
        onApplySuggestions={handleApplyAiSuggestions}
      />

      <AuthSyncModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        user={cloudUser}
        status={cloudStatus}
        lastSyncAt={lastSyncAt}
        onSignIn={handleSignIn}
        onSignUp={handleSignUp}
        onSignOut={handleSignOut}
        onManualSync={handleManualSync}
      />

      <InvestmentPreviewModal
        pending={pendingPdf}
        onClose={() => setPendingPdf(null)}
        onConfirm={handleConfirmPdfImport}
        onNotify={notify}
      />

      <AssetFlowModal
        target={assetFlowTarget}
        onClose={() => setAssetFlowTarget(null)}
        onSave={handleSaveAssetFlow}
      />

      <ConfirmModal
        open={Boolean(confirmDialog)}
        title={confirmDialog?.title || ''}
        message={confirmDialog?.message || ''}
        confirmLabel={confirmDialog?.confirmLabel}
        danger={confirmDialog?.danger}
        onConfirm={() => confirmDialog?.onConfirm()}
        onCancel={() => setConfirmDialog(null)}
      />

      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </div>
  );
}
