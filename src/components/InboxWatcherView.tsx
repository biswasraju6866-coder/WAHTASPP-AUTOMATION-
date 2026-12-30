import { useEffect, useState } from 'react';
import { Bot, CheckCircle2, Clock, Globe, MessageSquare, MessageSquarePlus, RefreshCw, Send, Sparkles, Zap } from 'lucide-react';
import { COMPANY_PRESETS, getCompanyPresetById } from '../shared/presets';
import type { HealthResponse, InboxMessage, ReplyLanguageOption, ReplyWatcherMode } from '../shared/types';
import { studioApi } from '../lib/api';
import { RealWhatsAppChatsPanel } from './RealWhatsAppChatsPanel';

interface InboxWatcherViewProps {
  health: HealthResponse;
  selectedCompanyId: string;
  onSelectCompany: (companyId: string) => void;
  onRefreshHealth: () => Promise<void>;
  onOpenConnectModal: (companyId?: string) => void;
  onReconnectForSync: (companyId: string) => Promise<void>;
}

export function InboxWatcherView({
  health,
  selectedCompanyId,
  onSelectCompany,
  onRefreshHealth,
  onOpenConnectModal,
  onReconnectForSync,
}: InboxWatcherViewProps) {
  const [inboxView, setInboxView] = useState<'real_chats' | 'auto_queue'>('real_chats');
  const [watcher, setWatcher] = useState<{
    enabled: boolean;
    mode: ReplyWatcherMode;
    companyId: string;
    replyLanguageMode: ReplyLanguageOption;
    followUpEnabled: boolean;
    followUpDelayMin: number;
    followUpMaxAttempts: number;
    followUpsSentCount: number;
    pollIntervalSec: number;
    lastCheckedAt?: string;
    autoRepliedCount: number;
  }>({
    enabled: health.watcher.enabled,
    mode: health.watcher.mode,
    companyId: selectedCompanyId || health.watcher.companyId,
    replyLanguageMode: health.watcher.replyLanguageMode ?? 'Auto',
    followUpEnabled: health.watcher.followUpEnabled ?? true,
    followUpDelayMin: health.watcher.followUpDelayMin ?? 15,
    followUpMaxAttempts: health.watcher.followUpMaxAttempts ?? 1,
    followUpsSentCount: health.watcher.followUpsSentCount ?? 0,
    pollIntervalSec: health.watcher.pollIntervalSec,
    lastCheckedAt: health.watcher.lastCheckedAt,
    autoRepliedCount: health.watcher.autoRepliedCount,
  });

  useEffect(() => {
    setWatcher((prev) => ({
      ...prev,
      enabled: health.watcher.enabled,
      mode: health.watcher.mode,
      companyId: selectedCompanyId,
      replyLanguageMode: health.watcher.replyLanguageMode ?? prev.replyLanguageMode,
      followUpEnabled: health.watcher.followUpEnabled ?? prev.followUpEnabled,
      followUpDelayMin: health.watcher.followUpDelayMin ?? prev.followUpDelayMin,
      followUpMaxAttempts: health.watcher.followUpMaxAttempts ?? prev.followUpMaxAttempts,
      followUpsSentCount: health.watcher.followUpsSentCount ?? prev.followUpsSentCount,
      autoRepliedCount: health.watcher.autoRepliedCount,
    }));
  }, [
    selectedCompanyId,
    health.watcher.enabled,
    health.watcher.mode,
    health.watcher.replyLanguageMode,
    health.watcher.followUpEnabled,
    health.watcher.followUpDelayMin,
    health.watcher.followUpMaxAttempts,
    health.watcher.followUpsSentCount,
    health.watcher.autoRepliedCount,
  ]);
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [replyDraftText, setReplyDraftText] = useState<string>('');
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguageOption>('Auto');
  const [loading, setLoading] = useState<boolean>(true);
  const [drafting, setDrafting] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);
  const [sweeping, setSweeping] = useState<boolean>(false);
  const [showSimulateForm, setShowSimulateForm] = useState<boolean>(false);
  const [simName, setSimName] = useState<string>('Bikash Sen');
  const [simPhone, setSimPhone] = useState<string>('9830199402');
  const [simText, setSimText] = useState<string>(
    'Dada, Karimpur-e 1500 sq ft barir interior design aar modular kitchen package koto theke start hoy?'
  );
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const loadInbox = async (silent = false) => {
    try {
      const data = await studioApi.getInbox();
      setWatcher(data.watcher);
      setMessages(data.messages);
      if (!selectedId && data.messages.length > 0) {
        const first = data.messages[0];
        setSelectedId(first.id);
        setReplyDraftText(first.draftReply || first.sentReply || '');
      }
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    void loadInbox(false);
  }, []);

  // Poll inbox live every 4 seconds so real incoming WhatsApp messages and automatic Gemini replies appear immediately
  useEffect(() => {
    const timer = setInterval(() => {
      void loadInbox(true);
    }, 4000);
    return () => clearInterval(timer);
  }, [selectedId]);

  const selectedMessage = messages.find((m) => m.id === selectedId) ?? messages[0] ?? null;
  const unreadCount = messages.filter((m) => m.status === 'unread').length;

  const handleSelectMessage = (msg: InboxMessage) => {
    setSelectedId(msg.id);
    setReplyDraftText(msg.draftReply || msg.sentReply || '');
    setFeedback(null);
  };

  const handleWatcherPatch = async (patch: {
    enabled?: boolean;
    mode?: ReplyWatcherMode;
    companyId?: string;
    replyLanguageMode?: ReplyLanguageOption;
    followUpEnabled?: boolean;
    followUpDelayMin?: number;
    followUpMaxAttempts?: number;
    pollIntervalSec?: number;
  }) => {
    setFeedback(null);
    const res = await studioApi.updateWatcher(patch);
    setWatcher(res.watcher);
    await onRefreshHealth();
  };

  const handleProcessUnreadNow = async () => {
    setSweeping(true);
    setFeedback(null);
    try {
      const res = await studioApi.processUnreadInbox();
      setMessages(res.messages);
      setWatcher(res.watcher);
      if (selectedMessage) {
        const refreshed = res.messages.find((m) => m.id === selectedMessage.id);
        if (refreshed) {
          setReplyDraftText(refreshed.draftReply || refreshed.sentReply || '');
        }
      }
      setFeedback({
        type: 'success',
        text:
          res.processed === 0
            ? 'All conversations are already handled.'
            : watcher.mode === 'auto_reply'
              ? `Auto-Reply answered ${res.processed} unread conversation(s) via Gemini and logged to JSONL.`
              : `Prepared Gemini drafts for ${res.processed} unread conversation(s) awaiting approval.`,
      });
      await onRefreshHealth();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Auto-reply sweep failed.' });
    } finally {
      setSweeping(false);
    }
  };

  const handleDraftWithGemini = async () => {
    if (!selectedMessage) return;
    setDrafting(true);
    setFeedback(null);
    try {
      const res = await studioApi.draftInboxReply(selectedMessage.id, {
        companyId: watcher.companyId,
        language: replyLanguage,
      });
      setMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
      setReplyDraftText(res.message.draftReply || '');
      setFeedback({
        type: 'success',
        text: `Gemini (${res.model}) drafted a ${res.message.language} reply for ${res.message.customerName}${
          replyLanguage === 'Auto' ? ' (Auto-detected)' : ''
        }.`,
      });
      await onRefreshHealth();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to draft reply.' });
    } finally {
      setDrafting(false);
    }
  };

  const handleApproveAndSend = async () => {
    if (!selectedMessage || !replyDraftText.trim()) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await studioApi.sendInboxReply(selectedMessage.id, replyDraftText);
      setMessages((prev) => prev.map((m) => (m.id === res.message.id ? res.message : m)));
      setFeedback({
        type: 'success',
        text: res.deliveredReal
          ? `Real WhatsApp reply sent to ${res.message.customerName} (${res.message.phone}).`
          : `Reply saved for ${res.message.customerName}. Link WhatsApp QR in the top bar for live WhatsApp delivery.`,
      });
      await onRefreshHealth();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to send reply.' });
    } finally {
      setSending(false);
    }
  };

  const handleSimulateLead = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    try {
      const res = await studioApi.simulateIncoming({
        phone: simPhone,
        customerName: simName,
        incomingText: simText,
        companyId: watcher.companyId,
        language: replyLanguage,
      });
      setMessages(res.messages);
      setSelectedId(res.message.id);
      setReplyDraftText(res.message.draftReply || res.message.sentReply || '');
      setShowSimulateForm(false);
      setFeedback({
        type: 'success',
        text:
          res.message.status === 'replied'
            ? `Auto-Reply Mode automatically generated & logged a ${res.message.language} reply for ${res.message.customerName}.`
            : `Incoming message from ${res.message.customerName} added to Inbox Watcher.`,
      });
      await onRefreshHealth();
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to test incoming chat.' });
    }
  };

  const activeCompanySession = health.whatsappSessions?.[selectedCompanyId] ?? health.whatsappWeb;
  const connectedSessionsList = Object.values(health.whatsappSessions ?? {}).filter((s) => s.status === 'connected');
  const isLiveConnected = connectedSessionsList.length > 0 || health.metaCloudApi.configured;

  return (
    <div className="space-y-6">
      {/* Frosted Watcher Control Ribbon */}
      <section className="glass-panel rounded-3xl p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-white">AI Auto-Reply Watcher (Live Inbox Assistant)</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              {isLiveConnected
                ? `${connectedSessionsList.length} WhatsApp account(s) live · Each linked number automatically replies from its own Brain in Bengali, English & Hindi`
                : 'Scan a WhatsApp QR for any business (or configure Meta Webhook) to automatically answer real customer DMs 24/7.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {/* Watcher ON/OFF */}
            <button
              type="button"
              role="switch"
              aria-checked={watcher.enabled}
              onClick={() => handleWatcherPatch({ enabled: !watcher.enabled })}
              className={`inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                watcher.enabled ? 'glass-active text-teal-100' : 'glass-btn-secondary text-slate-300'
              }`}
            >
              <Bot className="h-3.5 w-3.5 text-teal-300" />
              <span>Watcher: {watcher.enabled ? 'Active' : 'Paused'}</span>
            </button>

            {/* Draft Approval vs Auto-Reply Segmented Switch */}
            <div className="glass-well flex items-center gap-1 rounded-2xl p-1">
              <button
                type="button"
                onClick={() => handleWatcherPatch({ mode: 'draft_approval' })}
                aria-pressed={watcher.mode === 'draft_approval'}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  watcher.mode === 'draft_approval'
                    ? 'glass-tab-active'
                    : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                Draft Approval Mode
              </button>
              <button
                type="button"
                onClick={() => handleWatcherPatch({ mode: 'auto_reply' })}
                aria-pressed={watcher.mode === 'auto_reply'}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  watcher.mode === 'auto_reply'
                    ? 'glass-tab-active'
                    : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                Auto-Reply Mode
              </button>
            </div>
          </div>
        </div>

        {/* Company Context + Auto-Reply Sweep + Simulate Test */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <label htmlFor="watcher-company" className="text-xs font-medium text-slate-200">
                WhatsApp Account &amp; Brain
              </label>
              <select
                id="watcher-company"
                value={selectedCompanyId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  onSelectCompany(nextId);
                  void handleWatcherPatch({ companyId: nextId });
                }}
                className="glass-well rounded-xl px-3.5 py-2 text-xs text-white focus:outline-none"
              >
                {COMPANY_PRESETS.map((p) => {
                  const s = health.whatsappSessions?.[p.id];
                  const suffix =
                    s?.status === 'connected'
                      ? ` (${s.connectedPhone || 'Connected'})`
                      : ' (Not linked)';
                  return (
                    <option key={p.id} value={p.id} className="bg-[#0b1322] text-slate-100">
                      {p.shortName}
                      {suffix}
                    </option>
                  );
                })}
              </select>
            </div>

            <span className="font-mono text-xs text-teal-300/90 tabular-nums">
              Auto-replied: {watcher.autoRepliedCount} · Follow-ups sent: {watcher.followUpsSentCount}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={sweeping || unreadCount === 0}
              onClick={handleProcessUnreadNow}
              className="glass-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
            >
              {sweeping ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Zap className="h-3.5 w-3.5" />
              )}
              <span>
                {sweeping
                  ? 'Replying...'
                  : watcher.mode === 'auto_reply'
                    ? `Auto-Reply All Unread (${unreadCount})`
                    : `Draft All Unread (${unreadCount})`}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setShowSimulateForm((prev) => !prev)}
              className="glass-btn-secondary inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0"
            >
              <MessageSquarePlus className="h-3.5 w-3.5 text-teal-300" />
              <span>{showSimulateForm ? 'Close Test Form' : 'Test Incoming Message'}</span>
            </button>
          </div>
        </div>

        {/* Smart Follow-Up & Auto Language Control Row */}
        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3.5">
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              role="switch"
              aria-checked={watcher.followUpEnabled}
              onClick={() => handleWatcherPatch({ followUpEnabled: !watcher.followUpEnabled })}
              className={`inline-flex items-center gap-2 rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                watcher.followUpEnabled ? 'glass-active text-teal-100' : 'glass-btn-secondary text-slate-300'
              }`}
            >
              <Clock className="h-3.5 w-3.5 text-teal-300" />
              <span>Smart Follow-Up: {watcher.followUpEnabled ? 'Active' : 'Off'}</span>
            </button>

            <div className="flex items-center gap-1.5">
              <label htmlFor="followup-delay" className="text-[11px] text-slate-400">
                Wait if silent
              </label>
              <select
                id="followup-delay"
                value={watcher.followUpDelayMin}
                disabled={!watcher.followUpEnabled}
                onChange={(e) => void handleWatcherPatch({ followUpDelayMin: Number(e.target.value) })}
                className="glass-well rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none disabled:opacity-50"
              >
                <option value={5} className="bg-[#0b1322] text-slate-100">5 min</option>
                <option value={15} className="bg-[#0b1322] text-slate-100">15 min</option>
                <option value={30} className="bg-[#0b1322] text-slate-100">30 min</option>
                <option value={60} className="bg-[#0b1322] text-slate-100">60 min</option>
                <option value={120} className="bg-[#0b1322] text-slate-100">2 hours</option>
              </select>
            </div>

            <div className="flex items-center gap-1.5">
              <label htmlFor="followup-attempts" className="text-[11px] text-slate-400">
                Max nudges
              </label>
              <select
                id="followup-attempts"
                value={watcher.followUpMaxAttempts}
                disabled={!watcher.followUpEnabled}
                onChange={(e) => void handleWatcherPatch({ followUpMaxAttempts: Number(e.target.value) })}
                className="glass-well rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none disabled:opacity-50"
              >
                <option value={1} className="bg-[#0b1322] text-slate-100">1 follow-up</option>
                <option value={2} className="bg-[#0b1322] text-slate-100">2 follow-ups</option>
              </select>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <Globe className="h-3.5 w-3.5 text-teal-300 shrink-0" />
            <label htmlFor="watcher-reply-lang" className="text-[11px] text-slate-400">
              Auto-Reply Language
            </label>
            <select
              id="watcher-reply-lang"
              value={watcher.replyLanguageMode}
              onChange={(e) =>
                void handleWatcherPatch({ replyLanguageMode: e.target.value as ReplyLanguageOption })
              }
              className="glass-well rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none"
            >
              <option value="Auto" className="bg-[#0b1322] text-slate-100">Auto (BN / EN / HI)</option>
              <option value="Bengali" className="bg-[#0b1322] text-slate-100">Bengali</option>
              <option value="English" className="bg-[#0b1322] text-slate-100">English</option>
              <option value="Hindi" className="bg-[#0b1322] text-slate-100">Hindi</option>
            </select>
          </div>
        </div>

        {showSimulateForm && (
          <form
            onSubmit={handleSimulateLead}
            className="glass-well mt-4 grid grid-cols-1 gap-3 rounded-2xl p-4 sm:grid-cols-12"
          >
            <div className="sm:col-span-3">
              <label htmlFor="sim-name" className="block text-[11px] text-slate-300">
                Customer Name
              </label>
              <input
                id="sim-name"
                type="text"
                required
                value={simName}
                onChange={(e) => setSimName(e.target.value)}
                className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="sim-phone" className="block text-[11px] text-slate-300">
                Phone (+91)
              </label>
              <input
                id="sim-phone"
                type="text"
                required
                value={simPhone}
                onChange={(e) => setSimPhone(e.target.value)}
                className="glass-well mt-1 w-full rounded-xl px-3 py-2 font-mono text-xs text-white focus:outline-none"
              />
            </div>
            <div className="sm:col-span-4">
              <label htmlFor="sim-text" className="block text-[11px] text-slate-300">
                Incoming Message
              </label>
              <input
                id="sim-text"
                type="text"
                required
                value={simText}
                onChange={(e) => setSimText(e.target.value)}
                className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
              />
            </div>
            <div className="flex items-end sm:col-span-2">
              <button type="submit" className="glass-btn-primary w-full rounded-xl px-3 py-2 text-xs whitespace-nowrap">
                Trigger Auto-Reply
              </button>
            </div>
          </form>
        )}
      </section>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-2xl border px-4 py-3 text-xs backdrop-blur-md ${
            feedback.type === 'error'
              ? 'border-rose-400/35 bg-rose-500/10 text-rose-200'
              : 'border-teal-400/35 bg-teal-500/10 text-teal-100'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* View Switcher: Real WhatsApp Chats vs Auto-Reply Queue & Test Leads */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="glass-well inline-flex items-center gap-1 rounded-2xl p-1">
          <button
            type="button"
            onClick={() => setInboxView('real_chats')}
            aria-pressed={inboxView === 'real_chats'}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
              inboxView === 'real_chats'
                ? 'glass-tab-active'
                : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
            }`}
          >
            <MessageSquare className="h-3.5 w-3.5" />
            <span>
              Real WhatsApp Chats
              {typeof activeCompanySession.syncedChatsCount === 'number' && activeCompanySession.syncedChatsCount > 0
                ? ` (${activeCompanySession.syncedChatsCount})`
                : ''}
            </span>
          </button>
          <button
            type="button"
            onClick={() => setInboxView('auto_queue')}
            aria-pressed={inboxView === 'auto_queue'}
            className={`inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
              inboxView === 'auto_queue'
                ? 'glass-tab-active'
                : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            <span>Auto-Reply Log & Test Leads ({messages.length})</span>
          </button>
        </div>

        <span className="text-xs text-slate-400">
          {inboxView === 'real_chats'
            ? `Showing synced WhatsApp chats for ${getCompanyPresetById(selectedCompanyId).shortName}`
            : 'Auto-replied leads, Meta webhooks & incoming message simulator'}
        </span>
      </div>

      {inboxView === 'real_chats' ? (
        <RealWhatsAppChatsPanel
          key={selectedCompanyId}
          health={health}
          companyId={selectedCompanyId}
          onRefreshHealth={onRefreshHealth}
          onOpenConnectModal={() => onOpenConnectModal(selectedCompanyId)}
          onReconnectForSync={() => onReconnectForSync(selectedCompanyId)}
          onEnableAutoReply={() => handleWatcherPatch({ enabled: true, mode: 'auto_reply', companyId: selectedCompanyId })}
        />
      ) : (
        /* Split Pane: Auto-Reply Log & Test Conversations */
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
          <section aria-label="Unread WhatsApp conversations" className="glass-panel rounded-3xl p-4 lg:col-span-5">
            <div className="flex items-center justify-between px-1 pb-3">
              <h3 className="text-sm font-bold text-white">WhatsApp Inbox</h3>
              <span className="font-mono text-xs text-teal-300 tabular-nums">
                {messages.filter((m) => m.status !== 'replied').length} awaiting reply
              </span>
            </div>

            {loading ? (
              <div className="space-y-2.5 p-2">
                <div className="glass-well h-20 animate-pulse rounded-2xl" />
                <div className="glass-well h-20 animate-pulse rounded-2xl" />
              </div>
            ) : (
              <div className="space-y-2.5">
                {messages.map((msg) => {
                  const isSelected = selectedMessage?.id === msg.id;
                  const preset = getCompanyPresetById(msg.companyId);
                  return (
                    <button
                      key={msg.id}
                      type="button"
                      onClick={() => handleSelectMessage(msg)}
                      className={`w-full rounded-2xl p-3.5 text-left transition-all ${
                        isSelected ? 'glass-active' : 'glass-tile'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-white">{msg.customerName}</span>
                        <span
                          className={`font-mono text-[10px] ${
                            msg.status === 'replied'
                              ? 'text-teal-300'
                              : msg.status === 'draft_ready'
                                ? 'text-sky-300'
                                : 'text-amber-300'
                          }`}
                        >
                          {msg.status === 'replied'
                            ? msg.repliedMode === 'auto_reply'
                              ? 'Auto-Replied'
                              : 'Replied'
                            : msg.status === 'draft_ready'
                              ? 'Draft ready'
                              : 'Unread'}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                        {msg.phone} · {preset.shortName} · {msg.language}
                      </div>
                      <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-200">{msg.incomingText}</p>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section aria-label="Reply workspace" className="glass-panel flex flex-col justify-between rounded-3xl p-6 lg:col-span-7">
            {selectedMessage ? (
              <>
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-white/10 pb-4">
                    <div>
                      <h3 className="text-base font-bold text-white">{selectedMessage.customerName}</h3>
                      <div className="mt-0.5 font-mono text-xs text-teal-300/85 tabular-nums">
                        {selectedMessage.phone} · {getCompanyPresetById(selectedMessage.companyId).name}
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      <label htmlFor="reply-lang-select" className="text-xs text-slate-300">
                        Reply Language
                      </label>
                      <select
                        id="reply-lang-select"
                        value={replyLanguage}
                        onChange={(e) => setReplyLanguage(e.target.value as ReplyLanguageOption)}
                        className="glass-well rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none"
                      >
                        <option value="Auto" className="bg-[#0b1322] text-slate-100">Auto (Match Customer)</option>
                        <option value="Bengali" className="bg-[#0b1322] text-slate-100">Bengali</option>
                        <option value="English" className="bg-[#0b1322] text-slate-100">English</option>
                        <option value="Hindi" className="bg-[#0b1322] text-slate-100">Hindi</option>
                      </select>
                    </div>
                  </div>

                  {/* Conversation Thread */}
                  <div className="glass-well mt-4 space-y-4 rounded-2xl p-4">
                    <div className="flex justify-start">
                      <div className="glass-bubble-in max-w-[85%] rounded-2xl rounded-tl-sm px-4 py-3">
                        <div className="text-[11px] font-medium text-slate-300">{selectedMessage.customerName}</div>
                        <p className="mt-1 text-sm leading-relaxed text-slate-50">{selectedMessage.incomingText}</p>
                      </div>
                    </div>

                    {selectedMessage.sentReply && (
                      <div className="flex justify-end">
                        <div className="glass-bubble-out max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-3">
                          <div className="flex items-center justify-between gap-3 text-[11px] text-teal-200">
                            <span>
                              Sent Reply ({selectedMessage.repliedMode === 'auto_reply' ? 'Auto-Reply' : 'Approved'})
                            </span>
                            <CheckCircle2 className="h-3.5 w-3.5" />
                          </div>
                          <p className="mt-1 text-sm leading-relaxed text-slate-50">{selectedMessage.sentReply}</p>
                        </div>
                      </div>
                    )}

                    {(selectedMessage.matchedRuleTitle ||
                      (selectedMessage.matchedCatalogItems && selectedMessage.matchedCatalogItems.length > 0)) && (
                      <div className="border-t border-white/10 pt-2.5 font-mono text-[11px] text-slate-400">
                        {selectedMessage.matchedRuleTitle && (
                          <span>
                            Matched Rule: <span className="text-teal-300">{selectedMessage.matchedRuleTitle}</span>
                          </span>
                        )}
                        {selectedMessage.matchedRuleTitle &&
                          selectedMessage.matchedCatalogItems &&
                          selectedMessage.matchedCatalogItems.length > 0 && (
                            <span aria-hidden="true"> · </span>
                          )}
                        {selectedMessage.matchedCatalogItems && selectedMessage.matchedCatalogItems.length > 0 && (
                          <span>
                            Catalog:{' '}
                            <span className="text-teal-300">
                              {selectedMessage.matchedCatalogItems.join(', ')}
                            </span>
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Draft Editor */}
                  <div className="mt-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <label htmlFor="inbox-reply-textarea" className="text-xs font-medium text-slate-200">
                        Smart Reply Draft (1-Click Approve & Send)
                      </label>
                      <button
                        type="button"
                        disabled={drafting}
                        onClick={handleDraftWithGemini}
                        className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                      >
                        {drafting ? (
                          <RefreshCw className="h-3.5 w-3.5 animate-spin text-teal-300" />
                        ) : (
                          <Sparkles className="h-3.5 w-3.5 text-teal-300" />
                        )}
                        <span>{drafting ? 'Drafting...' : 'Draft Smart Reply with Gemini'}</span>
                      </button>
                    </div>

                    <textarea
                      id="inbox-reply-textarea"
                      rows={4}
                      value={replyDraftText}
                      onChange={(e) => setReplyDraftText(e.target.value)}
                      placeholder="Click 'Draft Smart Reply with Gemini' or type your reply directly..."
                      className="glass-well mt-2 w-full rounded-2xl px-3.5 py-3 text-sm leading-relaxed text-white placeholder:text-slate-500 focus:outline-none"
                    />
                  </div>
                </div>

                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
                  <span className="text-xs text-slate-400">
                    Mode:{' '}
                    <strong className="text-teal-300">
                      {watcher.mode === 'draft_approval' ? 'Draft Approval' : 'Auto-Reply (Automatic)'}
                    </strong>
                  </span>
                  <button
                    type="button"
                    disabled={!replyDraftText.trim() || sending}
                    onClick={handleApproveAndSend}
                    className="glass-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{sending ? 'Sending...' : 'Approve & Send Reply'}</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="py-16 text-center text-sm text-slate-400">Select a conversation to view and reply.</div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
