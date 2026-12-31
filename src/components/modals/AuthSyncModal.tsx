import { useState, type FormEvent } from 'react';
import type { User } from '@supabase/supabase-js';
import { CloudDownload, CloudUpload, LogOut, RefreshCw } from 'lucide-react';
import type { CloudSyncStatus } from '../../types/finance';
import { formatDateTimeBR } from '../../utils/formatters';
import { ModalShell } from './ModalShell';

interface AuthSyncModalProps {
  open: boolean;
  onClose: () => void;
  user: User | null;
  status: CloudSyncStatus;
  lastSyncAt: string | null;
  onSignIn: (email: string, password: string) => Promise<void>;
  onSignUp: (email: string, password: string) => Promise<string | null>;
  onSignOut: () => Promise<void>;
  onManualSync: (mode: 'auto' | 'push' | 'pull') => Promise<void>;
}

export function AuthSyncModal({
  open,
  onClose,
  user,
  status,
  lastSyncAt,
  onSignIn,
  onSignUp,
  onSignOut,
  onManualSync,
}: AuthSyncModalProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    if (!email.trim() || password.length < 6) {
      setFeedback({ text: 'Informe um e-mail válido e senha com ao menos 6 caracteres.', isError: true });
      return;
    }
    setBusy(true);
    try {
      if (mode === 'login') {
        await onSignIn(email.trim(), password);
        setPassword('');
        onClose();
      } else {
        const notice = await onSignUp(email.trim(), password);
        setPassword('');
        if (notice) {
          setFeedback({ text: notice, isError: false });
        } else {
          onClose();
        }
      }
    } catch (err) {
      setFeedback({
        text: err instanceof Error ? err.message : 'Erro ao autenticar.',
        isError: true,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <ModalShell
      open={open}
      onClose={onClose}
      title="Conta e Sincronização em Nuvem"
      subtitle="Seus dados locais ficam isolados por conta e mesclados automaticamente na nuvem"
      maxWidthClass="max-w-md"
    >
      {user ? (
        <div className="space-y-5">
          <div className="p-4 rounded-lg bg-[#050d0a] border border-[#142e22] space-y-1.5">
            <p className="text-xs text-[#8ea89a]">Conta conectada</p>
            <p className="text-sm font-semibold text-[#f0f7f3] break-all">{user.email}</p>
            <div className="flex items-center gap-2 text-xs text-[#8ea89a] pt-1">
              <span>
                Status:{' '}
                <strong className="text-[#7ed9ae] font-medium">
                  {status === 'syncing'
                    ? 'Sincronizando...'
                    : status === 'error'
                      ? 'Erro na última sincronização'
                      : 'Sincronizado'}
                </strong>
              </span>
              {lastSyncAt && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatDateTimeBR(lastSyncAt)}</span>
                </>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            <button
              type="button"
              disabled={status === 'syncing'}
              onClick={() => onManualSync('auto')}
              className="flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-[#006039] hover:bg-[#007a49] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${status === 'syncing' ? 'animate-spin' : ''}`} aria-hidden="true" />
              <span>Sincronizar e Mesclar Agora</span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={status === 'syncing'}
                onClick={() => onManualSync('push')}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#1a3a2b] bg-[#0a1d15] hover:bg-[#10291e] text-[#c7dbd0] text-xs font-medium transition-colors"
              >
                <CloudUpload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Enviar Local</span>
              </button>
              <button
                type="button"
                disabled={status === 'syncing'}
                onClick={() => onManualSync('pull')}
                className="flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-[#1a3a2b] bg-[#0a1d15] hover:bg-[#10291e] text-[#c7dbd0] text-xs font-medium transition-colors"
              >
                <CloudDownload className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Baixar Nuvem</span>
              </button>
            </div>
          </div>

          <div className="pt-3 border-t border-[#142e22] flex items-center justify-between gap-3">
            <p className="text-[11px] text-[#789485] leading-snug">
              Ao sair, a sessão local desta conta é isolada para evitar mistura com outras contas.
            </p>
            <button
              type="button"
              onClick={async () => {
                await onSignOut();
                onClose();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#4c1d27] text-rose-300 hover:bg-rose-950/50 text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Sair</span>
            </button>
          </div>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#050d0a] border border-[#142e22]">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setFeedback(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'login'
                  ? 'bg-[#0f291d] text-[#f0f7f3]'
                  : 'text-[#8ea89a] hover:text-[#d6e6dd]'
              }`}
            >
              Entrar
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setFeedback(null);
              }}
              className={`py-1.5 text-xs font-medium rounded-md transition-colors ${
                mode === 'signup'
                  ? 'bg-[#0f291d] text-[#f0f7f3]'
                  : 'text-[#8ea89a] hover:text-[#d6e6dd]'
              }`}
            >
              Criar Conta
            </button>
          </div>

          <div>
            <label htmlFor="auth-email" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
              E-mail
            </label>
            <input
              id="auth-email"
              type="email"
              required
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="seu@email.com"
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm text-[#f0f7f3] placeholder:text-[#526e5f] focus:outline-none focus:border-[#2fa06e]"
            />
          </div>

          <div>
            <label htmlFor="auth-password" className="block text-xs font-medium text-[#9bb5a7] mb-1.5">
              Senha
            </label>
            <input
              id="auth-password"
              type="password"
              required
              minLength={6}
              autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Mínimo 6 caracteres"
              className="w-full px-3 py-2 rounded-lg bg-[#050d0a] border border-[#183829] text-sm text-[#f0f7f3] placeholder:text-[#526e5f] focus:outline-none focus:border-[#2fa06e]"
            />
          </div>

          {feedback && (
            <p
              className={`text-xs rounded-lg px-3 py-2 border ${
                feedback.isError
                  ? 'bg-rose-950/50 border-rose-800/60 text-rose-200'
                  : 'bg-emerald-950/50 border-emerald-800/60 text-emerald-200'
              }`}
            >
              {feedback.text}
            </p>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full py-2.5 rounded-lg bg-[#006039] hover:bg-[#007a49] disabled:opacity-60 text-white text-xs font-semibold transition-colors"
          >
            {busy
              ? mode === 'login'
                ? 'Entrando...'
                : 'Criando conta...'
              : mode === 'login'
                ? 'Entrar e Sincronizar'
                : 'Criar Conta Gratuita'}
          </button>
        </form>
      )}
    </ModalShell>
  );
}
