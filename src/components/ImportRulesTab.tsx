import { useRef, useState, type ChangeEvent, type DragEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
} from 'lucide-react';
import { CATEGORIES } from '../constants/finance';
import {
  computeHashesAndDeduplicate,
  detectAndParseWorkbook,
  isOle2Encrypted,
} from '../parsers/spreadsheetParsers';
import type {
  BrokerName,
  CategorizationRule,
  InvestmentsState,
  ParsedBatch,
  Transaction,
  UploadRecord,
} from '../types/finance';
import {
  formatBRL,
  formatDateTimeBR,
  formatMonthLabel,
  normalizeText,
} from '../utils/formatters';

interface ImportRulesTabProps {
  transactions: Transaction[];
  rules: CategorizationRule[];
  uploads: UploadRecord[];
  investments: InvestmentsState;
  onConfirmBatches: (batches: ParsedBatch[]) => void;
  onDeleteUpload: (uploadId: string) => void;
  onUploadInvestmentPdf: (file: File) => void;
  onUpdateSnapshotField: (
    month: string,
    broker: BrokerName,
    field: 'fxRate' | 'netFlow',
    value: number
  ) => void;
  onDeleteSnapshot: (month: string, broker: BrokerName) => void;
  onAddRule: (keyword: string, category: string) => void;
  onDeleteRule: (id: string) => void;
  onReapplyRules: () => void;
  onExportBackup: () => void;
  onImportBackup: (file: File) => void;
  onResetAllData: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'warning' | 'info') => void;
}

export function ImportRulesTab({
  transactions,
  rules,
  uploads,
  investments,
  onConfirmBatches,
  onDeleteUpload,
  onUploadInvestmentPdf,
  onUpdateSnapshotField,
  onDeleteSnapshot,
  onAddRule,
  onDeleteRule,
  onReapplyRules,
  onExportBackup,
  onImportBackup,
  onResetAllData,
  onNotify,
}: ImportRulesTabProps) {
  const sheetInputRef = useRef<HTMLInputElement | null>(null);
  const pdfInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const [pendingBatches, setPendingBatches] = useState<ParsedBatch[]>([]);
  const [encryptedFile, setEncryptedFile] = useState<string | null>(null);
  const [sheetDragging, setSheetDragging] = useState(false);
  const [pdfDragging, setPdfDragging] = useState(false);

  const [ruleKeyword, setRuleKeyword] = useState('');
  const [ruleCategory, setRuleCategory] = useState('Alimentação');

  const processSpreadsheetFiles = async (fileList: FileList | null) => {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    setEncryptedFile(null);

    const parsedList: ParsedBatch[] = [];
    for (const file of files) {
      try {
        const buffer = await file.arrayBuffer();
        if (isOle2Encrypted(buffer)) {
          setEncryptedFile(file.name);
          onNotify(`"${file.name}" está protegido por senha.`, 'warning');
          continue;
        }
        const draft = detectAndParseWorkbook(buffer, file.name, rules);
        const batch = computeHashesAndDeduplicate(draft, transactions);
        parsedList.push(batch);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Erro desconhecido';
        if (/password|encrypt|decrypt/i.test(msg)) {
          setEncryptedFile(file.name);
          onNotify(`"${file.name}" está protegido por senha.`, 'warning');
        } else {
          onNotify(`Erro ao ler "${file.name}": ${msg}`, 'error');
        }
      }
    }

    if (parsedList.length > 0) {
      setPendingBatches(parsedList);
    }
  };

  const handleUpdateBatchMonth = (idx: number, newMonth: string) => {
    setPendingBatches((prev) =>
      prev.map((b, i) => {
        if (i !== idx) return b;
        return computeHashesAndDeduplicate(
          {
            fileName: b.fileName,
            formatLabel: b.formatLabel,
            origin: b.origin,
            billingMonth: newMonth,
            isVariableMonth: b.isVariableMonth,
            items: b.items,
          },
          transactions
        );
      })
    );
  };

  const handleSheetDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setSheetDragging(false);
    void processSpreadsheetFiles(e.dataTransfer.files);
  };

  const handlePdfDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setPdfDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onUploadInvestmentPdf(file);
  };

  const handleRuleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const kw = normalizeText(ruleKeyword);
    if (!kw) return;
    onAddRule(kw, ruleCategory);
    setRuleKeyword('');
  };

  const snapshotEntries = Object.entries(investments.snapshots || {})
    .sort((a, b) => b[0].localeCompare(a[0]))
    .flatMap(([month, snap]) =>
      (Object.keys(snap.brokers || {}) as BrokerName[]).map((broker) => ({
        month,
        broker,
        data: snap.brokers[broker]!,
      }))
    );

  const totalPendingNew = pendingBatches.reduce((s, b) => s + b.processedItems.length, 0);

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-[#f0f7f3] tracking-tight">
          Importar Extratos, PDFs & Regras
        </h1>
        <p className="text-xs sm:text-sm text-[#8ea89a] mt-0.5">
          Importação local com deduplicação automática por hash e regras personalizáveis
        </p>
      </div>

      {/* Dropzones Row */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Bank Spreadsheets */}
        <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">
              Extratos Bancários & Faturas (Excel / CSV)
            </h2>
            <span className="text-xs text-[#789485]">Itaú · BTG · CSV</span>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => sheetInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                sheetInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setSheetDragging(true);
            }}
            onDragLeave={() => setSheetDragging(false)}
            onDrop={handleSheetDrop}
            className={`cursor-pointer rounded-xl border border-dashed p-8 text-center transition-colors ${
              sheetDragging
                ? 'border-[#2fa06e] bg-[#0d281c]'
                : 'border-[#1d4231] hover:border-[#2fa06e] bg-[#050d0a]'
            }`}
          >
            <FileSpreadsheet className="w-8 h-8 text-[#2fa06e] mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm font-medium text-[#e6efe9]">
              Arraste planilhas XLS, XLSX ou CSV aqui
            </p>
            <p className="text-xs text-[#789485] mt-1">
              ou clique para selecionar um ou vários arquivos
            </p>
            <input
              ref={sheetInputRef}
              type="file"
              multiple
              accept=".xls,.xlsx,.csv"
              className="hidden"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                void processSpreadsheetFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {encryptedFile && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-amber-950/40 border border-amber-800/50 text-xs text-amber-200">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              <div>
                <strong>{encryptedFile}</strong> está protegido por senha (criptografia Excel).
                Abra o arquivo no Excel/Google Sheets, salve uma cópia sem senha e importe novamente.
              </div>
            </div>
          )}

          {/* Pending Batches Preview */}
          {pendingBatches.length > 0 && (
            <div className="space-y-3 pt-2 border-t border-[#142e22]">
              <div className="space-y-2">
                {pendingBatches.map((b, idx) => (
                  <div
                    key={`${b.fileName}_${idx}`}
                    className="p-3 rounded-lg bg-[#050d0a] border border-[#142e22] flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#f0f7f3] truncate">{b.fileName}</p>
                      <p className="text-[#8ea89a] mt-0.5 tabular-nums">
                        {b.formatLabel} · {b.processedItems.length} novo(s) · {b.duplicatesCount}{' '}
                        duplicado(s) ignorado(s)
                      </p>
                    </div>
                    {!b.isVariableMonth && (
                      <div className="flex items-center gap-2 shrink-0">
                        <label className="text-[11px] text-[#789485]" htmlFor={`bm-${idx}`}>
                          Fatura:
                        </label>
                        <input
                          id={`bm-${idx}`}
                          type="month"
                          value={b.billingMonth}
                          onChange={(e) => handleUpdateBatchMonth(idx, e.target.value)}
                          className="px-2 py-1 rounded bg-[#081711] border border-[#1a3a2b] text-xs text-[#f0f7f3]"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setPendingBatches([])}
                  className="px-3.5 py-2 rounded-lg border border-[#1a3a2b] text-xs text-[#b5cdc0] hover:text-white"
                >
                  Descartar
                </button>
                <button
                  type="button"
                  disabled={totalPendingNew === 0}
                  onClick={() => {
                    onConfirmBatches(pendingBatches);
                    setPendingBatches([]);
                  }}
                  className="px-4 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] disabled:opacity-40 text-white text-xs font-semibold"
                >
                  Confirmar Importação ({totalPendingNew})
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Investment PDFs */}
        <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22] space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">
              Extratos de Investimentos (PDF)
            </h2>
            <span className="text-xs text-[#789485]">BTG · Clear · Avenue</span>
          </div>

          <div
            role="button"
            tabIndex={0}
            onClick={() => pdfInputRef.current?.click()}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                pdfInputRef.current?.click();
              }
            }}
            onDragOver={(e) => {
              e.preventDefault();
              setPdfDragging(true);
            }}
            onDragLeave={() => setPdfDragging(false)}
            onDrop={handlePdfDrop}
            className={`cursor-pointer rounded-xl border border-dashed p-8 text-center transition-colors ${
              pdfDragging
                ? 'border-[#c9a84c] bg-[#1a180a]'
                : 'border-[#1d4231] hover:border-[#c9a84c] bg-[#050d0a]'
            }`}
          >
            <FileText className="w-8 h-8 text-[#c9a84c] mx-auto mb-3" aria-hidden="true" />
            <p className="text-sm font-medium text-[#e6efe9]">
              Arraste o PDF de Posição Consolidada aqui
            </p>
            <p className="text-xs text-[#789485] mt-1">
              Leitura 100% local via PDF.js + cotação automática PTAX para Avenue (USD)
            </p>
            <input
              ref={pdfInputRef}
              type="file"
              accept=".pdf"
              className="hidden"
              onChange={(e: ChangeEvent<HTMLInputElement>) => {
                const file = e.target.files?.[0];
                if (file) onUploadInvestmentPdf(file);
                e.target.value = '';
              }}
            />
          </div>

          {/* Saved Snapshots History */}
          {snapshotEntries.length > 0 && (
            <div className="space-y-2 pt-2 border-t border-[#142e22] max-h-56 overflow-y-auto pr-1">
              <p className="text-xs font-medium text-[#9bb5a7]">
                Snapshots de Patrimônio salvos ({snapshotEntries.length})
              </p>
              {snapshotEntries.map(({ month, broker, data }) => {
                const totalBrl = (data.assets || []).reduce((s, a) => s + (a.netValue || 0), 0);
                return (
                  <div
                    key={`${month}_${broker}`}
                    className="p-2.5 rounded-lg bg-[#050d0a] border border-[#142e22] flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <span className="font-medium text-[#f0f7f3]">
                        {formatMonthLabel(month)} · {broker}
                      </span>
                      <span className="text-[#789485] ml-2 font-mono tabular-nums">
                        {formatBRL(totalBrl)}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="inline-flex items-center gap-1 text-[11px] text-[#789485]">
                        <span>Fluxo:</span>
                        <input
                          type="number"
                          step="0.01"
                          defaultValue={data.netFlow || 0}
                          onBlur={(e) =>
                            onUpdateSnapshotField(
                              month,
                              broker,
                              'netFlow',
                              parseFloat(e.target.value) || 0
                            )
                          }
                          className="w-24 px-2 py-0.5 rounded bg-[#081711] border border-[#1a3a2b] font-mono text-xs text-[#e6efe9]"
                        />
                      </label>
                      {broker === 'Avenue' && (
                        <label className="inline-flex items-center gap-1 text-[11px] text-[#789485]">
                          <span>USD:</span>
                          <input
                            type="number"
                            step="0.0001"
                            defaultValue={data.fxRate || 5.8}
                            onBlur={(e) =>
                              onUpdateSnapshotField(
                                month,
                                broker,
                                'fxRate',
                                Math.max(0.01, parseFloat(e.target.value) || 5.8)
                              )
                            }
                            className="w-20 px-2 py-0.5 rounded bg-[#081711] border border-[#1a3a2b] font-mono text-xs text-[#e6efe9]"
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        onClick={() => onDeleteSnapshot(month, broker)}
                        aria-label={`Remover snapshot ${broker} de ${formatMonthLabel(month)}`}
                        className="p-1 text-[#6f8c7d] hover:text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Rules & Upload History Row */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Categorization Rules */}
        <div className="lg:col-span-7 p-5 rounded-xl bg-[#081711] border border-[#142e22] space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[#f0f7f3]">
                Regras Automáticas de Categorização ({rules.length})
              </h2>
              <p className="text-xs text-[#789485] mt-0.5">
                Configure palavras-chave personalizadas (incluindo transferências ou viagens)
              </p>
            </div>
            <button
              type="button"
              onClick={onReapplyRules}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#1a3a2b] text-xs font-medium text-[#c7dbd0] hover:bg-[#0f261b]"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Reaplicar nos Lançamentos</span>
            </button>
          </div>

          <form onSubmit={handleRuleSubmit} className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={ruleKeyword}
              onChange={(e) => setRuleKeyword(e.target.value)}
              placeholder="Palavra-chave (ex.: SUPERMERCADO, PIX FULANO)"
              aria-label="Palavra-chave da regra"
              className="flex-1 px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#f0f7f3] placeholder:text-[#5b7868] focus:outline-none focus:border-[#2fa06e]"
            />
            <select
              aria-label="Categoria da regra"
              value={ruleCategory}
              onChange={(e) => setRuleCategory(e.target.value)}
              className="px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-xs text-[#f0f7f3] focus:outline-none focus:border-[#2fa06e]"
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#006039] hover:bg-[#007a49] text-white text-xs font-semibold shrink-0"
            >
              <Plus className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Adicionar</span>
            </button>
          </form>

          <div className="max-h-64 overflow-y-auto divide-y divide-[#10261c] border border-[#142e22] rounded-lg bg-[#050d0a]">
            {rules.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2 text-xs hover:bg-[#0b1f16]"
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="font-mono text-[#e6efe9] truncate">{r.keyword}</span>
                  <span aria-hidden="true" className="text-[#526e5f]">
                    →
                  </span>
                  <span className="text-[#7ed9ae] shrink-0">{r.category}</span>
                </div>
                <button
                  type="button"
                  onClick={() => onDeleteRule(r.id)}
                  aria-label={`Remover regra ${r.keyword}`}
                  className="p-1 text-[#6f8c7d] hover:text-rose-400 shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                </button>
              </div>
            ))}
          </div>
        </div>

        {/* Upload History + Backup */}
        <div className="lg:col-span-5 space-y-5">
          <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22] space-y-3">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">
              Histórico de Importações ({uploads.length})
            </h2>
            {uploads.length === 0 ? (
              <p className="text-xs text-[#789485] py-4">
                Nenhuma planilha importada ainda.
              </p>
            ) : (
              <div className="max-h-52 overflow-y-auto space-y-2 pr-1">
                {uploads.map((u) => (
                  <div
                    key={u.id}
                    className="p-3 rounded-lg bg-[#050d0a] border border-[#142e22] flex items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-medium text-[#e6efe9] truncate">{u.fileName}</p>
                      <p className="text-[11px] text-[#789485] mt-0.5 tabular-nums">
                        {u.origin} · {u.addedCount} item(ns) · {formatDateTimeBR(u.uploadedAt)}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteUpload(u.id)}
                      aria-label={`Desfazer importação ${u.fileName}`}
                      className="p-1.5 rounded-md text-[#789485] hover:text-rose-400 hover:bg-rose-950/40 shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-5 rounded-xl bg-[#081711] border border-[#142e22] space-y-3">
            <h2 className="text-sm font-semibold text-[#f0f7f3]">Backup & Dados Locais</h2>
            <p className="text-xs text-[#789485]">
              Exporte ou restaure um arquivo JSON completo com despesas, regras e investimentos.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={onExportBackup}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#1a3a2b] bg-[#0a1d15] hover:bg-[#102b1f] text-[#e6efe9] text-xs font-medium"
              >
                <Download className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Exportar JSON</span>
              </button>
              <button
                type="button"
                onClick={() => backupInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#1a3a2b] bg-[#0a1d15] hover:bg-[#102b1f] text-[#e6efe9] text-xs font-medium"
              >
                <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Restaurar JSON</span>
              </button>
              <button
                type="button"
                onClick={onResetAllData}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#4c1d27] text-rose-300 hover:bg-rose-950/40 text-xs font-medium"
              >
                <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Limpar Tudo</span>
              </button>
              <input
                ref={backupInputRef}
                type="file"
                accept=".json"
                className="hidden"
                onChange={(e: ChangeEvent<HTMLInputElement>) => {
                  const file = e.target.files?.[0];
                  if (file) onImportBackup(file);
                  e.target.value = '';
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
