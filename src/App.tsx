import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Bot,
  Cloud,
  Globe,
  Layers,
  Menu,
  MessageSquareText,
  QrCode,
  Smartphone,
  Terminal,
  X,
} from 'lucide-react';
import { COMPANY_PRESETS, getCompanyPresetById } from './shared/presets';
import { summarizeConnectedSessions } from './shared/sessionRouting';
import type { HealthResponse, QueueJob, SendingMode } from './shared/types';
import { studioApi } from './lib/api';
import { QrSessionModal } from './components/QrSessionModal';
import { CampaignWriterView } from './components/CampaignWriterView';
import { QueueSenderView } from './components/QueueSenderView';
import { InboxWatcherView } from './components/InboxWatcherView';
import { KnowledgeBaseView } from './components/KnowledgeBaseView';
import { IntegrationLogsView } from './components/IntegrationLogsView';

type NavTab = 'writer' | 'queue' | 'inbox' | 'brain' | 'integration';

const NAV_ITEMS: { id: NavTab; label: string; icon: typeof MessageSquareText }[] = [
  { id: 'writer', label: 'AI Campaign Writer', icon: MessageSquareText },
  { id: 'queue', label: 'Queue & Bulk Sender', icon: Layers },
  { id: 'inbox', label: 'Inbox Auto-Reply', icon: Bot },
  { id: 'brain', label: 'Auto-Reply Brain', icon: BookOpen },
  { id: 'integration', label: 'AI Manager & Logs', icon: Terminal },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('writer');
  const [mobileNavOpen, setMobileNavOpen] = useState<boolean>(false);
  const [selectedCompanyId, setSelectedCompanyId] = useState<string>(COMPANY_PRESETS[0].id);

  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [pendingJobs, setPendingJobs] = useState<QueueJob[]>([]);
  const [sentJobs, setSentJobs] = useState<QueueJob[]>([]);
  const [failedJobs, setFailedJobs] = useState<QueueJob[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [qrModalOpen, setQrModalOpen] = useState<boolean>(false);
  const [modalCompanyId, setModalCompanyId] = useState<string>(COMPANY_PRESETS[0].id);
  const [sessionBusy, setSessionBusy] = useState<boolean>(false);
  const [queuePrefill, setQueuePrefill] = useState<{
    companyId: string;
    message: string;
    mediaPath: string;
    mediaLabel: string;
  } | null>(null);

  const refreshAll = useCallback(async () => {
    try {
      const [h, q] = await Promise.all([studioApi.getHealth(selectedCompanyId), studioApi.getQueue()]);
      setHealth(h);
      setPendingJobs(q.pending);
      setSentJobs(q.sent);
      setFailedJobs(q.failed);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to reach local automation server.');
    }
  }, [selectedCompanyId]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  // Poll live dispatch progress while a campaign batch is running
  useEffect(() => {
    if (!health?.dispatch.running) return;
    const timer = setInterval(() => {
      void refreshAll();
    }, 900);
    return () => clearInterval(timer);
  }, [health?.dispatch.running, refreshAll]);

  const handleConnectWhatsApp = async (companyId: string = selectedCompanyId, forceRefresh = false) => {
    setModalCompanyId(companyId);
    setQrModalOpen(true);
    setSessionBusy(true);
    try {
      const res = await studioApi.connectSession(companyId, forceRefresh);
      setHealth(res.health);
    } finally {
      setSessionBusy(false);
    }
  };

  const handleOpenWhatsAppAccounts = (companyId: string = selectedCompanyId, autoStartQr = false) => {
    setModalCompanyId(companyId);
    setQrModalOpen(true);
    const targetSession = health?.whatsappSessions?.[companyId];
    if (autoStartQr && targetSession?.status !== 'connected') {
      void handleConnectWhatsApp(companyId, false);
    }
  };

  const handleDisconnect = async (companyId: string = modalCompanyId) => {
    setSessionBusy(true);
    try {
      const res = await studioApi.disconnectSession(companyId);
      setHealth(res.health);
    } finally {
      setSessionBusy(false);
    }
  };

  const handleReconnectForSync = async (companyId: string = selectedCompanyId) => {
    setModalCompanyId(companyId);
    setSessionBusy(true);
    try {
      await studioApi.disconnectSession(companyId);
      setQrModalOpen(true);
      const res = await studioApi.connectSession(companyId, true);
      setHealth(res.health);
    } finally {
      setSessionBusy(false);
    }
  };

  const handleModeSwitch = async (mode: SendingMode) => {
    const res = await studioApi.updateSettings({ sendingMode: mode });
    setHealth(res.health);
  };

  const handleSendDraftToQueue = (payload: {
    companyId: string;
    message: string;
    mediaPath: string;
    mediaLabel: string;
  }) => {
    setQueuePrefill(payload);
    setActiveTab('queue');
  };

  const allSessions = health?.whatsappSessions ?? {};
  const sessionSummary = summarizeConnectedSessions(allSessions);
  const activeSession = allSessions[selectedCompanyId] ?? health?.whatsappWeb;
  const activeCompanyPreset = getCompanyPresetById(selectedCompanyId);
  const waStatus = activeSession?.status ?? 'disconnected';
  const quotaPct = health
    ? Math.min(100, Math.round((health.safety.sentToday / Math.max(1, health.safety.dailyLimit)) * 100))
    : 0;
  const activeNavMeta = NAV_ITEMS.find((item) => item.id === activeTab) ?? NAV_ITEMS[0];

  return (
    <div className="studio-canvas min-h-screen text-slate-100">
      <div className="mx-auto flex min-h-screen max-w-[1620px] gap-4 p-2.5 sm:p-4 lg:gap-5 lg:p-5">
        {/* Floating Desktop Frosted Glass Dock */}
        <aside className="glass-dock sticky top-5 hidden h-[calc(100vh-2.5rem)] w-[274px] shrink-0 flex-col justify-between overflow-y-auto rounded-[26px] p-4.5 lg:flex">
          <div>
            {/* Brand Wordmark */}
            <div className="flex items-center gap-3 px-1.5 pt-0.5">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl border border-white/35 bg-gradient-to-br from-teal-300 via-teal-400 to-sky-400 text-[#031319] shadow-[0_10px_22px_-8px_rgba(45,212,191,0.55)]">
                <MessageSquareText className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="truncate font-display text-base font-extrabold tracking-tight text-white">
                  WA Studio
                </div>
                <div className="truncate font-mono text-[11px] text-teal-200/75">
                  Omnichannel Glass Agent
                </div>
              </div>
            </div>

            {/* Primary Navigation */}
            <nav aria-label="Studio sections" className="mt-7 space-y-1.5">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                const badgeCount =
                  item.id === 'queue'
                    ? health?.queue.pending
                    : item.id === 'inbox'
                      ? health?.watcher.unreadCount
                      : undefined;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveTab(item.id)}
                    aria-current={active ? 'page' : undefined}
                    className={`group relative flex w-full items-center justify-between gap-2 rounded-2xl px-3.5 py-2.5 text-left text-sm font-medium transition-all whitespace-nowrap ${
                      active
                        ? 'glass-active text-white'
                        : 'border border-transparent text-slate-300/80 hover:border-white/10 hover:bg-white/[0.045] hover:text-white'
                    }`}
                  >
                    <span className="flex items-center gap-2.5">
                      {active && (
                        <span
                          aria-hidden="true"
                          className="h-4 w-1 rounded-full bg-gradient-to-b from-teal-300 to-sky-400"
                        />
                      )}
                      <Icon
                        className={`h-4 w-4 shrink-0 transition-colors ${
                          active ? 'text-teal-300' : 'text-slate-400 group-hover:text-teal-200'
                        }`}
                      />
                      <span>{item.label}</span>
                    </span>
                    {badgeCount !== undefined && badgeCount > 0 && (
                      <span className="font-mono text-xs font-semibold text-teal-200 tabular-nums">
                        {badgeCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Bottom Dual Sending Mode & Daily Quota Glass Controls */}
          <div className="mt-6 space-y-3">
            <div className="glass-tile rounded-2xl p-3.5">
              <div className="text-xs font-semibold text-white">Sending Engine Mode</div>
              <div className="glass-well mt-2 grid grid-cols-1 gap-1.5 rounded-xl p-1.5">
                <button
                  type="button"
                  onClick={() => void handleModeSwitch('whatsapp_web')}
                  aria-pressed={health?.activeMode === 'whatsapp_web'}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                    health?.activeMode === 'whatsapp_web'
                      ? 'glass-tab-active'
                      : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Globe className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">WhatsApp Web (Free)</span>
                </button>
                <button
                  type="button"
                  onClick={() => void handleModeSwitch('meta_cloud_api')}
                  aria-pressed={health?.activeMode === 'meta_cloud_api'}
                  className={`flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition-all whitespace-nowrap ${
                    health?.activeMode === 'meta_cloud_api'
                      ? 'glass-tab-active'
                      : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                  }`}
                >
                  <Cloud className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">Meta Cloud API v20.0</span>
                </button>
              </div>
              <p className="mt-2 truncate font-mono text-[10px] text-slate-400">
                {health?.activeMode === 'meta_cloud_api'
                  ? health.metaCloudApi.configured
                    ? 'Meta Graph token active'
                    : 'Set WHATSAPP_TOKEN in .env'
                  : `Profile: ${health?.whatsappWeb.profileDir ?? './.chrome_profile'}`}
              </p>
            </div>

            <div className="glass-well rounded-2xl p-3.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300">Daily Safe Quota</span>
                <span className="font-mono font-medium text-teal-300 tabular-nums">
                  {health?.safety.sentToday ?? 0}/{health?.safety.dailyLimit ?? 50}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-teal-300 via-teal-400 to-sky-400 transition-all"
                  style={{ width: `${quotaPct}%` }}
                />
              </div>
            </div>
          </div>
        </aside>

        {/* Mobile Frosted Glass Navigation Drawer */}
        {mobileNavOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
            <div className="fixed inset-0 bg-slate-950/70 backdrop-blur-md" onClick={() => setMobileNavOpen(false)} />
            <div className="glass-dock relative z-10 flex w-72 flex-col justify-between rounded-r-[28px] p-5">
              <div>
                <div className="flex items-center justify-between">
                  <span className="font-display text-base font-extrabold text-white">WA Studio</span>
                  <button
                    type="button"
                    aria-label="Close navigation menu"
                    onClick={() => setMobileNavOpen(false)}
                    className="glass-btn-secondary flex h-9 w-9 items-center justify-center rounded-xl"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <nav className="mt-6 space-y-1.5">
                  {NAV_ITEMS.map((item) => {
                    const Icon = item.icon;
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setActiveTab(item.id);
                          setMobileNavOpen(false);
                        }}
                        className={`flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-sm font-medium transition-all ${
                          active ? 'glass-active text-white' : 'text-slate-300 hover:bg-white/[0.05] hover:text-white'
                        }`}
                      >
                        <Icon className={`h-4 w-4 ${active ? 'text-teal-300' : 'text-slate-400'}`} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </nav>
              </div>
              <div className="font-mono text-[11px] text-slate-400">
                D:\AI\WHATSAPP AUTOMATION · :3095
              </div>
            </div>
          </div>
        )}

        {/* Main Floating Glass Content Column */}
        <div className="flex min-w-0 flex-1 flex-col gap-5">
          {/* Floating Sticky Glass Command Bar */}
          <header className="glass-topbar sticky top-3 z-30 rounded-2xl px-4 py-3.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-4">
              {/* Left: Mobile menu button + Active Studio Title & Unboxed Live Metadata */}
              <div className="flex min-w-0 items-center gap-3.5">
                <button
                  type="button"
                  onClick={() => setMobileNavOpen(true)}
                  aria-label="Open navigation menu"
                  className="glass-btn-secondary flex h-10 w-10 items-center justify-center rounded-xl lg:hidden"
                >
                  <Menu className="h-5 w-5" />
                </button>

                <div className="min-w-0">
                  <div className="flex flex-wrap items-baseline gap-2.5">
                    <h1 className="truncate font-display text-base font-bold tracking-tight text-white sm:text-lg">
                      WhatsApp Automation Studio
                    </h1>
                    <span className="hidden font-mono text-[11px] text-teal-200/75 sm:inline">
                      / {activeNavMeta.label}
                    </span>
                  </div>

                  {/* Clean unboxed live connection metadata with typographic separators */}
                  <div
                    data-testid="live-status-bar"
                    className="mt-0.5 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-300"
                  >
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <span
                        aria-hidden="true"
                        className={`h-2 w-2 rounded-full ${
                          sessionSummary.connectedCount > 0
                            ? 'bg-teal-400 shadow-[0_0_8px_rgba(45,212,191,0.7)]'
                            : waStatus === 'qr_pending'
                              ? 'bg-amber-400'
                              : 'bg-rose-400'
                        }`}
                      />
                      <span className={sessionSummary.connectedCount > 0 ? 'text-teal-200' : 'text-slate-200'}>
                        WhatsApp ({sessionSummary.connectedCount}/{sessionSummary.totalCount || COMPANY_PRESETS.length}):{' '}
                        {activeSession?.status === 'connected'
                          ? `${activeCompanyPreset.shortName} ${activeSession.connectedPhone ? `(${activeSession.connectedPhone})` : ''}${
                              (activeSession.syncedChatsCount ?? 0) > 0
                                ? ` · ${activeSession.syncedChatsCount} chats`
                                : ''
                            }`
                          : sessionSummary.connectedCount > 0
                            ? `${activeCompanyPreset.shortName} not linked`
                            : waStatus === 'qr_pending'
                              ? 'Scan QR Code'
                              : 'Needs QR Scan'}
                      </span>
                    </span>

                    <span aria-hidden="true" className="text-slate-600">·</span>

                    <span className={health?.gemini.configured ? 'text-sky-200' : 'text-amber-300'}>
                      Gemini ({health?.gemini.model ?? 'gemini-3.5-flash-lite'}):{' '}
                      {health?.gemini.configured ? 'Connected' : 'Key Required'}
                    </span>

                    <span aria-hidden="true" className="text-slate-600">·</span>

                    <span className="font-mono text-[11px] text-slate-300 tabular-nums">
                      Queue: {health?.queue.pending ?? 0} Pending / {health?.queue.sent ?? 0} Sent /{' '}
                      {health?.queue.failed ?? 0} Failed
                    </span>
                  </div>
                </div>
              </div>

              {/* Right: Multi-WhatsApp Account Manager & QR Connection Trigger */}
              <div className="flex items-center gap-2.5 shrink-0">
                <button
                  type="button"
                  disabled={sessionBusy}
                  onClick={() => handleOpenWhatsAppAccounts(selectedCompanyId, sessionSummary.connectedCount === 0)}
                  className={`${
                    sessionSummary.connectedCount > 0 ? 'glass-btn-secondary text-teal-100' : 'glass-btn-primary'
                  } inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap shrink-0`}
                >
                  {sessionSummary.connectedCount > 0 ? (
                    <Smartphone className="h-3.5 w-3.5 text-teal-300" />
                  ) : (
                    <QrCode className="h-4 w-4" />
                  )}
                  <span>
                    {sessionBusy
                      ? 'Opening...'
                      : sessionSummary.connectedCount > 0
                        ? `WhatsApp Accounts (${sessionSummary.connectedCount}/${sessionSummary.totalCount || COMPANY_PRESETS.length})`
                        : 'Connect WhatsApp Web (Scan QR)'}
                  </span>
                </button>
              </div>
            </div>
          </header>

          {/* Main Workspace Viewport */}
          <main className="flex-1 pb-4">
            {loadError ? (
              <div role="alert" className="glass-panel rounded-3xl p-6 text-sm text-rose-200">
                <p className="font-semibold text-white">Server connection error</p>
                <p className="mt-1 text-xs text-rose-200/90">{loadError}</p>
                <button
                  type="button"
                  onClick={() => void refreshAll()}
                  className="glass-btn-primary mt-4 rounded-xl px-4 py-2 text-xs"
                >
                  Retry Connection
                </button>
              </div>
            ) : !health ? (
              <div className="space-y-4">
                <div className="glass-panel h-36 animate-pulse rounded-3xl" />
                <div className="glass-panel h-80 animate-pulse rounded-3xl" />
              </div>
            ) : (
              <>
                {activeTab === 'writer' && (
                  <CampaignWriterView
                    selectedCompanyId={selectedCompanyId}
                    onSelectCompany={setSelectedCompanyId}
                    geminiConfigured={health.gemini.configured}
                    geminiModel={health.gemini.model}
                    onSendDraftToQueue={handleSendDraftToQueue}
                  />
                )}

                {activeTab === 'queue' && (
                  <QueueSenderView
                    health={health}
                    pending={pendingJobs}
                    sent={sentJobs}
                    failed={failedJobs}
                    prefill={queuePrefill}
                    onClearPrefill={() => setQueuePrefill(null)}
                    onRefreshAll={refreshAll}
                  />
                )}

                {activeTab === 'inbox' && (
                  <InboxWatcherView
                    health={health}
                    selectedCompanyId={selectedCompanyId}
                    onSelectCompany={setSelectedCompanyId}
                    onRefreshHealth={refreshAll}
                    onOpenConnectModal={(cid) => handleOpenWhatsAppAccounts(cid ?? selectedCompanyId, true)}
                    onReconnectForSync={(cid) => handleReconnectForSync(cid)}
                  />
                )}

                {activeTab === 'brain' && (
                  <KnowledgeBaseView
                    selectedCompanyId={selectedCompanyId}
                    onSelectCompany={setSelectedCompanyId}
                    geminiConfigured={health.gemini.configured}
                    geminiModel={health.gemini.model}
                    whatsappSessions={health.whatsappSessions}
                    onOpenWhatsAppAccounts={handleOpenWhatsAppAccounts}
                    activeWatcherCompanyId={health.watcher.companyId}
                    watcherAutoReplyOn={health.watcher.enabled && health.watcher.mode === 'auto_reply'}
                    onActivateBrainForAutoReply={async (companyId) => {
                      const res = await studioApi.updateWatcher({
                        enabled: true,
                        mode: 'auto_reply',
                        companyId,
                      });
                      setHealth(res.health);
                    }}
                    onRefreshHealth={refreshAll}
                  />
                )}

                {activeTab === 'integration' && (
                  <IntegrationLogsView health={health} onRefreshAll={refreshAll} />
                )}
              </>
            )}
          </main>
        </div>
      </div>

      {/* Multi-WhatsApp Account Manager & Live QR / 8-Digit Pairing Dialog */}
      {health && (
        <QrSessionModal
          open={qrModalOpen}
          activeCompanyId={modalCompanyId}
          sessions={health.whatsappSessions}
          busy={sessionBusy}
          onSelectCompany={setModalCompanyId}
          onRefreshHealth={refreshAll}
          onConnectCompany={handleConnectWhatsApp}
          onDisconnectCompany={handleDisconnect}
          onOpenChatsForCompany={(cid) => {
            setSelectedCompanyId(cid);
            setActiveTab('inbox');
          }}
          onClose={() => setQrModalOpen(false)}
        />
      )}
    </div>
  );
}
