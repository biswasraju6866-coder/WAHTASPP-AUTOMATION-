import { useEffect, useState } from 'react';
import {
  Building2,
  CheckCircle2,
  KeyRound,
  MessageSquare,
  Power,
  QrCode,
  RefreshCw,
  Smartphone,
  X,
} from 'lucide-react';
import { COMPANY_PRESETS, getCompanyPresetById } from '../shared/presets';
import { summarizeConnectedSessions } from '../shared/sessionRouting';
import type { WhatsAppWebSessionInfo } from '../shared/types';
import { studioApi } from '../lib/api';

interface QrSessionModalProps {
  open: boolean;
  activeCompanyId: string;
  sessions: Record<string, WhatsAppWebSessionInfo>;
  busy: boolean;
  onSelectCompany: (companyId: string) => void;
  onRefreshHealth: () => Promise<void>;
  onConnectCompany: (companyId: string, forceRefresh?: boolean) => Promise<void>;
  onDisconnectCompany: (companyId: string) => Promise<void>;
  onOpenChatsForCompany: (companyId: string) => void;
  onClose: () => void;
}

export function QrSessionModal({
  open,
  activeCompanyId,
  sessions,
  busy,
  onSelectCompany,
  onRefreshHealth,
  onConnectCompany,
  onDisconnectCompany,
  onOpenChatsForCompany,
  onClose,
}: QrSessionModalProps) {
  const [linkMethod, setLinkMethod] = useState<'qr' | 'code'>('qr');
  const [phoneInput, setPhoneInput] = useState<string>('');
  const [pairingCode, setPairingCode] = useState<string | null>(null);
  const [codeLoading, setCodeLoading] = useState<boolean>(false);
  const [codeError, setCodeError] = useState<string | null>(null);

  const preset = getCompanyPresetById(activeCompanyId);
  const session: WhatsAppWebSessionInfo = sessions[activeCompanyId] ?? {
    companyId: activeCompanyId,
    status: 'disconnected',
    profileDir: `./.chrome_profile/baileys_sessions/${activeCompanyId}`,
    runtime: 'disconnected',
    note: `Link a dedicated WhatsApp phone for ${preset.shortName}.`,
  };
  const summary = summarizeConnectedSessions(sessions);

  // Reset pairing code display when switching between business accounts
  useEffect(() => {
    setPairingCode(null);
    setCodeError(null);
  }, [activeCompanyId]);

  // Poll live WhatsApp session every 1.5s while QR is pending so scan transitions immediately
  useEffect(() => {
    if (!open) return;
    if (session.status !== 'qr_pending') return;
    const timer = setInterval(() => {
      void onRefreshHealth();
    }, 1500);
    return () => clearInterval(timer);
  }, [open, session.status, onRefreshHealth]);

  if (!open) return null;

  const handleRequestPairingCode = async (e: React.FormEvent) => {
    e.preventDefault();
    setCodeLoading(true);
    setCodeError(null);
    setPairingCode(null);
    try {
      const res = await studioApi.requestPairingCode(phoneInput, activeCompanyId);
      setPairingCode(res.pairingCode);
      await onRefreshHealth();
    } catch (err) {
      setCodeError(err instanceof Error ? err.message : 'Unable to generate pairing code.');
    } finally {
      setCodeLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
    >
      <div className="glass-dock max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-[28px] p-6 text-slate-100">
        <div className="flex items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-teal-300">
              Multi-WhatsApp Account Manager · {summary.connectedCount}/{summary.totalCount} Connected
            </p>
            <h2 id="qr-modal-title" className="mt-1 text-xl font-bold tracking-tight text-white">
              Link Dedicated WhatsApp Numbers per Brain
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close WhatsApp linking dialog"
            className="glass-btn-secondary flex h-9 w-9 shrink-0 items-center justify-center rounded-xl"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Business Account Selector Grid */}
        <div className="mt-4">
          <div className="text-[11px] font-medium text-slate-400">
            Select a Business Brain to connect or manage its dedicated WhatsApp number (all connected numbers run 24/7 together):
          </div>
          <div className="mt-2.5 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {COMPANY_PRESETS.map((company) => {
              const s = sessions[company.id];
              const isSelected = company.id === activeCompanyId;
              const isConnected = s?.status === 'connected';
              const isPending = s?.status === 'qr_pending';
              return (
                <button
                  key={company.id}
                  type="button"
                  onClick={() => onSelectCompany(company.id)}
                  aria-pressed={isSelected}
                  className={`rounded-2xl p-2.5 text-left transition-all ${
                    isSelected ? 'glass-active' : 'glass-tile'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex min-w-0 items-center gap-1.5">
                      <Building2 className={`h-3.5 w-3.5 shrink-0 ${isSelected ? 'text-teal-300' : 'text-slate-400'}`} />
                      <span className="truncate text-xs font-bold text-white">{company.shortName}</span>
                    </span>
                    <span
                      aria-hidden="true"
                      className={`h-2 w-2 shrink-0 rounded-full ${
                        isConnected ? 'bg-teal-400' : isPending ? 'bg-amber-400' : 'bg-slate-600'
                      }`}
                    />
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] tabular-nums text-slate-400">
                    {isConnected
                      ? `${s.connectedPhone || 'Connected'}${
                          (s.syncedChatsCount ?? 0) > 0 ? ` · ${s.syncedChatsCount} chats` : ''
                        }`
                      : isPending
                        ? 'QR pending...'
                        : 'Not linked yet'}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Business Session Panel */}
        <div className="mt-5 border-t border-white/10 pt-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-white">{preset.name}</h3>
              <p className="font-mono text-[11px] text-slate-400">
                Isolated profile: {session.profileDir}
              </p>
            </div>
            <span
              className={`font-mono text-xs font-semibold ${
                session.status === 'connected'
                  ? 'text-teal-300'
                  : session.status === 'qr_pending'
                    ? 'text-amber-300'
                    : 'text-slate-300'
              }`}
            >
              {session.status === 'connected'
                ? 'Live Connected'
                : session.status === 'qr_pending'
                  ? 'Waiting for Phone Scan'
                  : 'Ready to Connect'}
            </span>
          </div>

          {session.status === 'connected' ? (
            <div className="glass-well mt-4 flex flex-col items-center justify-center rounded-2xl p-6 text-center">
              <CheckCircle2 className="h-11 w-11 text-teal-300" />
              <div className="mt-3 text-base font-bold text-white">
                {session.connectedName || `${preset.shortName} WhatsApp`}
              </div>
              <div className="mt-1 font-mono text-sm text-teal-300 tabular-nums">
                {session.connectedPhone || 'Session Active'}
                {(session.syncedChatsCount ?? 0) > 0 ? ` · ${session.syncedChatsCount} synced chats` : ''}
              </div>
              <p className="mt-2 max-w-md text-xs leading-relaxed text-slate-300">
                Incoming WhatsApp messages on this number are automatically answered using{' '}
                <strong className="text-teal-200">{preset.shortName}&apos;s Auto-Reply Brain</strong>. You can link
                other businesses above at the same time without disconnecting this phone.
              </p>

              <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onOpenChatsForCompany(activeCompanyId);
                    onClose();
                  }}
                  className="glass-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
                >
                  <MessageSquare className="h-3.5 w-3.5" />
                  <span>Open {preset.shortName} Chats</span>
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDisconnectCompany(activeCompanyId)}
                  className="glass-btn-secondary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-rose-200 whitespace-nowrap"
                >
                  <Power className="h-3.5 w-3.5 text-rose-300" />
                  <span>Disconnect {preset.shortName}</span>
                </button>
              </div>
            </div>
          ) : (
            <>
              {/* Method Switch: Scan QR vs 8-Digit Phone Pairing Code */}
              <div className="glass-well mt-4 grid grid-cols-2 gap-1.5 rounded-2xl p-1">
                <button
                  type="button"
                  onClick={() => setLinkMethod('qr')}
                  aria-pressed={linkMethod === 'qr'}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                    linkMethod === 'qr' ? 'glass-tab-active' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>Scan Live QR Code</span>
                </button>
                <button
                  type="button"
                  onClick={() => setLinkMethod('code')}
                  aria-pressed={linkMethod === 'code'}
                  className={`inline-flex items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                    linkMethod === 'code' ? 'glass-tab-active' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  <span>8-Digit Phone Code</span>
                </button>
              </div>

              {linkMethod === 'qr' ? (
                <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-[224px_1fr] sm:items-center">
                  <div className="glass-well flex flex-col items-center justify-center rounded-2xl p-4">
                    {session.qrDataUrl ? (
                      <div className="overflow-hidden rounded-xl bg-white p-2 shadow-inner">
                        <img
                          src={session.qrDataUrl}
                          alt={`Live WhatsApp QR code for ${preset.shortName}`}
                          referrerPolicy="no-referrer"
                          className="h-44 w-44 object-contain"
                        />
                      </div>
                    ) : session.status === 'qr_pending' || busy ? (
                      <div className="flex h-44 w-44 flex-col items-center justify-center gap-2.5 rounded-xl border border-white/10 bg-slate-950/60 text-center">
                        <RefreshCw className="h-6 w-6 animate-spin text-teal-300" />
                        <span className="px-3 text-xs leading-relaxed text-slate-300">
                          {session.note.includes('verified') || session.note.includes('Finalizing')
                            ? 'Phone verified! Finishing login...'
                            : `Fetching live QR for ${preset.shortName}...`}
                        </span>
                      </div>
                    ) : (
                      <div className="flex h-44 w-44 flex-col items-center justify-center gap-3 rounded-xl border border-white/10 bg-slate-950/60 p-4 text-center">
                        <QrCode className="h-8 w-8 text-teal-300/75" />
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void onConnectCompany(activeCompanyId, false)}
                          className="glass-btn-primary rounded-xl px-3.5 py-2 text-xs whitespace-nowrap"
                        >
                          Generate Live QR
                        </button>
                      </div>
                    )}
                    <span className="mt-2.5 max-w-full truncate font-mono text-[10px] text-teal-300/85">
                      {preset.shortName}
                    </span>
                  </div>

                  <div className="space-y-3 text-sm text-slate-300">
                    <p className="text-xs leading-relaxed text-slate-100">{session.note}</p>
                    <ol className="space-y-2 text-xs leading-relaxed">
                      <li className="flex items-start gap-2">
                        <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-300" />
                        <span>
                          Open WhatsApp on your <strong className="text-white">{preset.shortName}</strong> phone → menu
                          (⋮) → Linked Devices → Link a Device.
                        </span>
                      </li>
                      <li className="flex items-start gap-2">
                        <QrCode className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-300" />
                        <span>
                          Scan this QR code. It connects separately without affecting your other linked WhatsApp numbers.
                        </span>
                      </li>
                    </ol>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleRequestPairingCode} className="mt-5 space-y-4">
                  <p className="text-xs leading-relaxed text-slate-300">
                    Link <strong className="text-white">{preset.shortName}</strong> without a QR camera: enter that
                    business&apos;s WhatsApp number (+91 default), then open{' '}
                    <strong className="text-white">WhatsApp → Linked Devices → Link with phone number</strong> and enter
                    the 8-digit code.
                  </p>

                  <div className="flex flex-col gap-3 sm:flex-row">
                    <input
                      type="text"
                      required
                      aria-label={`WhatsApp phone number for ${preset.shortName}`}
                      value={phoneInput}
                      onChange={(e) => setPhoneInput(e.target.value)}
                      placeholder="9830012345 or +919830012345"
                      className="glass-well flex-1 rounded-xl px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={codeLoading}
                      className="glass-btn-primary rounded-xl px-5 py-2.5 text-xs whitespace-nowrap shrink-0"
                    >
                      {codeLoading ? 'Generating...' : 'Get 8-Digit Code'}
                    </button>
                  </div>

                  {codeError && (
                    <div role="alert" className="rounded-2xl border border-rose-400/35 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-200">
                      {codeError}
                    </div>
                  )}

                  {pairingCode && (
                    <div className="glass-well rounded-2xl p-5 text-center">
                      <div className="text-xs text-slate-400">
                        Enter this code in WhatsApp on your {preset.shortName} phone
                      </div>
                      <div className="mt-2 font-mono text-3xl font-bold tracking-[0.22em] text-teal-300 tabular-nums">
                        {pairingCode}
                      </div>
                    </div>
                  )}
                </form>
              )}

              <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onConnectCompany(activeCompanyId, true)}
                  className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0"
                >
                  <RefreshCw className={`h-3.5 w-3.5 text-teal-300 ${busy ? 'animate-spin' : ''}`} />
                  <span>{session.qrDataUrl ? 'Refresh Live QR' : `Generate Live QR (${preset.shortName})`}</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="glass-btn-secondary rounded-xl px-4 py-2 text-xs font-medium whitespace-nowrap shrink-0"
                >
                  Close
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
