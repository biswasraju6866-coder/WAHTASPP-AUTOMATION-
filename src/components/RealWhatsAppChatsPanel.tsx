import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Bot,
  CheckCheck,
  Clock,
  MessageSquare,
  QrCode,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Users,
  Zap,
} from 'lucide-react';
import type {
  HealthResponse,
  LanguageOption,
  LeadIntentTag,
  ReplyLanguageOption,
  WhatsAppChatMessage,
  WhatsAppChatThread,
} from '../shared/types';
import { getCompanyPresetById } from '../shared/presets';
import { studioApi } from '../lib/api';

function getIntentDisplay(tag?: LeadIntentTag): {
  label: string;
  textClass: string;
  dotClass: string;
} | null {
  switch (tag) {
    case 'serious_requirement':
      return { label: 'Serious Requirement', textClass: 'text-teal-300', dotClass: 'bg-teal-300' };
    case 'casual_inquiry':
      return { label: 'Casual Inquiry', textClass: 'text-amber-300', dotClass: 'bg-amber-400' };
    case 'followup_sent':
      return { label: 'Follow-Up Sent', textClass: 'text-sky-300', dotClass: 'bg-sky-400' };
    case 'awaiting_reply':
      return { label: 'Awaiting Reply', textClass: 'text-slate-300', dotClass: 'bg-slate-400' };
    default:
      return null;
  }
}

interface RealWhatsAppChatsPanelProps {
  health: HealthResponse;
  companyId: string;
  onRefreshHealth: () => Promise<void>;
  onOpenConnectModal: () => void;
  onReconnectForSync: () => Promise<void>;
  onEnableAutoReply?: () => Promise<void>;
}

function formatChatTime(timestampMs: number): string {
  if (!timestampMs) return '';
  const date = new Date(timestampMs);
  const now = new Date();
  const sameDay =
    date.getDate() === now.getDate() &&
    date.getMonth() === now.getMonth() &&
    date.getFullYear() === now.getFullYear();

  if (sameDay) {
    return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return date.toLocaleDateString([], { day: '2-digit', month: 'short' });
}

function getInitials(name: string): string {
  const clean = name.replace(/[^\p{L}\p{N}\s]/gu, '').trim();
  if (!clean) return 'WA';
  const parts = clean.split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
}

export function RealWhatsAppChatsPanel({
  health,
  companyId,
  onRefreshHealth,
  onOpenConnectModal,
  onReconnectForSync,
  onEnableAutoReply,
}: RealWhatsAppChatsPanelProps) {
  const [chats, setChats] = useState<WhatsAppChatThread[]>([]);
  const [totalSynced, setTotalSynced] = useState<number>(0);
  const [syncProgress, setSyncProgress] = useState<number>(health.whatsappWeb.historySyncProgress ?? 0);
  const [search, setSearch] = useState<string>('');
  const [includeGroups, setIncludeGroups] = useState<boolean>(false);
  const [loadingList, setLoadingList] = useState<boolean>(true);

  const [selectedJid, setSelectedJid] = useState<string | null>(null);
  const [activeThread, setActiveThread] = useState<WhatsAppChatThread | null>(null);
  const [threadMessages, setThreadMessages] = useState<WhatsAppChatMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState<boolean>(false);

  const [composerText, setComposerText] = useState<string>('');
  const [replyLanguage, setReplyLanguage] = useState<ReplyLanguageOption>('Auto');
  const [draftMeta, setDraftMeta] = useState<{
    rule?: string;
    catalog: string[];
    model: string;
    detectedLanguage?: LanguageOption;
    isFollowUp?: boolean;
  } | null>(null);
  const [drafting, setDrafting] = useState<boolean>(false);
  const [draftingFollowUp, setDraftingFollowUp] = useState<boolean>(false);
  const [autoSending, setAutoSending] = useState<boolean>(false);
  const [sweepingUnread, setSweepingUnread] = useState<boolean>(false);
  const [sending, setSending] = useState<boolean>(false);
  const [resyncing, setResyncing] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const companySession = health.whatsappSessions?.[companyId] ?? health.whatsappWeb;
  const isConnected = companySession.status === 'connected';
  const isAutoReplyLive = health.watcher.enabled && health.watcher.mode === 'auto_reply';
  const activeCompany = getCompanyPresetById(companyId);
  const unreadRealDmCount = chats.filter((c) => !c.isGroup && c.unreadCount > 0 && !c.lastMessageFromMe).length;

  // Reset active selection cleanly whenever the operator switches to a different business WhatsApp account
  useEffect(() => {
    setSelectedJid(null);
    setActiveThread(null);
    setThreadMessages([]);
    setDraftMeta(null);
    setFeedback(null);
    setLoadingList(true);
    setSyncProgress(companySession.historySyncProgress ?? 0);
  }, [companyId]);

  const fetchChats = useCallback(
    async (silent = false) => {
      try {
        const res = await studioApi.getRealChats(companyId, search, includeGroups);
        setChats(res.chats);
        setTotalSynced(res.totalSynced);
        setSyncProgress(res.historySyncProgress);
        if (res.chats.length === 0) {
          setSelectedJid(null);
          setActiveThread(null);
          setThreadMessages([]);
        } else if (!selectedJid || !res.chats.some((c) => c.jid === selectedJid)) {
          setSelectedJid(res.chats[0].jid);
        }
      } finally {
        if (!silent) setLoadingList(false);
      }
    },
    [companyId, search, includeGroups, selectedJid]
  );

  const fetchThread = useCallback(
    async (jid: string, silent = false) => {
      if (!silent) setLoadingThread(true);
      try {
        const res = await studioApi.getRealChatMessages(jid, companyId);
        setActiveThread(res.thread);
        setThreadMessages(res.messages);
      } catch {
        if (!silent) {
          setActiveThread(null);
          setThreadMessages([]);
        }
      } finally {
        if (!silent) setLoadingThread(false);
      }
    },
    [companyId]
  );

  useEffect(() => {
    void fetchChats(false);
  }, [fetchChats]);

  useEffect(() => {
    if (!selectedJid) {
      setActiveThread(null);
      setThreadMessages([]);
      return;
    }
    void fetchThread(selectedJid, false);
  }, [selectedJid, fetchThread]);

  // Auto-poll real synced chats & active conversation every 3 seconds
  useEffect(() => {
    const timer = setInterval(() => {
      void fetchChats(true);
      if (selectedJid) {
        void fetchThread(selectedJid, true);
      }
    }, 3000);
    return () => clearInterval(timer);
  }, [fetchChats, fetchThread, selectedJid]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [threadMessages.length, selectedJid]);

  const handleDraftAiReply = async () => {
    if (!selectedJid) return;
    setDrafting(true);
    setFeedback(null);
    try {
      const res = await studioApi.draftRealChatAiReply(selectedJid, {
        companyId,
        language: replyLanguage,
      });
      setComposerText(res.reply);
      setDraftMeta({
        rule: res.matchedRuleTitle,
        catalog: res.matchedCatalogItems,
        model: res.model,
        detectedLanguage: res.detectedLanguage,
        isFollowUp: false,
      });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to draft AI reply.' });
    } finally {
      setDrafting(false);
    }
  };

  const handleDraftSmartFollowUp = async () => {
    if (!selectedJid) return;
    setDraftingFollowUp(true);
    setFeedback(null);
    try {
      const res = await studioApi.draftSmartFollowUp(selectedJid, {
        companyId,
        language: replyLanguage,
      });
      setComposerText(res.reply);
      setDraftMeta({
        rule: 'Smart Follow-Up (Intent Qualification)',
        catalog: [],
        model: res.model,
        detectedLanguage: res.detectedLanguage,
        isFollowUp: true,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to draft smart follow-up.',
      });
    } finally {
      setDraftingFollowUp(false);
    }
  };

  const handleSendMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!selectedJid || !composerText.trim() || sending) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await studioApi.sendRealChatMessage(selectedJid, composerText.trim(), companyId);
      setComposerText('');
      setDraftMeta(null);
      if (res.thread) setActiveThread(res.thread);
      setThreadMessages(res.messages);
      await Promise.all([fetchChats(true), onRefreshHealth()]);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to send message.' });
    } finally {
      setSending(false);
    }
  };

  const handleAutoReplyNow = async () => {
    if (!selectedJid || !isConnected || autoSending) return;
    setAutoSending(true);
    setFeedback(null);
    try {
      const res = await studioApi.autoReplyRealChat(selectedJid, {
        companyId,
        language: replyLanguage,
      });
      setComposerText('');
      setDraftMeta(null);
      if (res.thread) setActiveThread(res.thread);
      setThreadMessages(res.messages);
      setFeedback({
        type: 'success',
        text: `AI Auto-Reply sent live to ${res.thread?.name || 'customer'} in ${res.detectedLanguage} via ${res.model}${
          res.matchedRuleTitle ? ` (Rule: ${res.matchedRuleTitle})` : ''
        }.`,
      });
      await Promise.all([fetchChats(true), onRefreshHealth()]);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to auto-reply.' });
    } finally {
      setAutoSending(false);
    }
  };

  const handleAutoReplyUnreadRealChats = async () => {
    if (!isConnected || sweepingUnread) return;
    setSweepingUnread(true);
    setFeedback(null);
    try {
      const res = await studioApi.autoReplyAllUnreadRealChats(companyId);
      setFeedback({
        type: 'success',
        text:
          res.repliedCount === 0
            ? 'No unanswered unread customer DMs found right now.'
            : `Automatically replied to ${res.repliedCount} unread real WhatsApp chat(s) using ${activeCompany.shortName} Brain.`,
      });
      await Promise.all([fetchChats(true), onRefreshHealth()]);
      if (selectedJid) await fetchThread(selectedJid, true);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Auto-reply sweep failed.' });
    } finally {
      setSweepingUnread(false);
    }
  };

  const handleReconnectResync = async () => {
    setResyncing(true);
    setFeedback(null);
    try {
      await onReconnectForSync();
    } finally {
      setResyncing(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Live 24/7 Auto-Reply Status Frosted Banner */}
      <div className="glass-tile flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5">
        <div className="min-w-0 text-xs">
          <div className="flex flex-wrap items-center gap-2 font-semibold text-white">
            <Bot className={`h-4 w-4 shrink-0 ${isAutoReplyLive && isConnected ? 'text-teal-300' : 'text-amber-300'}`} />
            <span>
              {isConnected && isAutoReplyLive
                ? `24/7 Auto-Reply ON (${companySession.connectedPhone || 'Live'}) · ${activeCompany.shortName} Brain`
                : isConnected
                  ? `${activeCompany.shortName} Connected (${companySession.connectedPhone || 'Live'}) · Auto-Reply is in Draft/Paused mode`
                  : `${activeCompany.shortName} WhatsApp Not Linked Yet`}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {isConnected && isAutoReplyLive
              ? `Incoming DMs on ${companySession.connectedPhone || activeCompany.shortName} are answered automatically in 1–2s using ${activeCompany.shortName}'s Products, Services & Rules.`
              : isConnected
                ? 'Turn on Auto-Reply Mode above so every new incoming customer DM is answered automatically.'
                : `Connect a dedicated WhatsApp phone for ${activeCompany.shortName} so it runs alongside your other linked WhatsApp accounts.`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isConnected && !isAutoReplyLive && onEnableAutoReply && (
            <button
              type="button"
              onClick={() => void onEnableAutoReply()}
              className="glass-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs whitespace-nowrap"
            >
              <Zap className="h-3.5 w-3.5" />
              <span>Turn ON 24/7 Auto-Reply</span>
            </button>
          )}
          {isConnected && unreadRealDmCount > 0 && (
            <button
              type="button"
              disabled={sweepingUnread}
              onClick={() => void handleAutoReplyUnreadRealChats()}
              className="glass-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs whitespace-nowrap"
            >
              {sweepingUnread ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              <span>
                {sweepingUnread ? 'Auto-Replying...' : `Auto-Reply Unread Real Chats (${unreadRealDmCount})`}
              </span>
            </button>
          )}
        </div>
      </div>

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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left Pane: Real WhatsApp Chat List */}
        <section
          aria-label="Synced WhatsApp Chats"
          className="glass-panel flex flex-col rounded-3xl p-4 lg:col-span-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-1 pb-3">
            <div>
              <h3 className="text-sm font-bold text-white">Real WhatsApp Chats</h3>
              <p className="mt-0.5 font-mono text-[11px] text-teal-300/85 tabular-nums">
                {isConnected
                  ? `${totalSynced} synced DM chat(s)${syncProgress > 0 && syncProgress < 100 ? ` · Syncing ${syncProgress}%` : ''}`
                  : 'WhatsApp not linked yet'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={includeGroups}
                onClick={() => setIncludeGroups((prev) => !prev)}
                className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-semibold transition-all whitespace-nowrap ${
                  includeGroups ? 'glass-active text-teal-100' : 'glass-btn-secondary text-slate-300'
                }`}
              >
                <Users className="h-3 w-3" />
                <span>Groups</span>
              </button>
              <button
                type="button"
                aria-label="Refresh WhatsApp chats"
                onClick={() => void fetchChats(false)}
                className="glass-btn-secondary flex h-8 w-8 items-center justify-center rounded-xl text-teal-300"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          {/* Search Input */}
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              aria-label="Search WhatsApp chats"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, phone, or message..."
              className="glass-well w-full rounded-xl py-2 pl-9 pr-3 text-xs text-white placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          {/* Chat List Content */}
          {loadingList ? (
            <div className="space-y-2.5 p-1">
              <div className="glass-well h-16 animate-pulse rounded-2xl" />
              <div className="glass-well h-16 animate-pulse rounded-2xl" />
              <div className="glass-well h-16 animate-pulse rounded-2xl" />
            </div>
          ) : chats.length === 0 ? (
            <div className="glass-well flex flex-1 flex-col items-center justify-center rounded-2xl px-5 py-10 text-center">
              <MessageSquare className="h-7 w-7 text-teal-300/75" />
              {!isConnected ? (
                <>
                  <p className="mt-3 text-sm font-semibold text-white">
                    {activeCompany.shortName} WhatsApp Not Connected Yet
                  </p>
                  <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                    Link a dedicated WhatsApp number for {activeCompany.shortName} by scanning a QR code. Your other connected business WhatsApp accounts stay active in parallel.
                  </p>
                  <button
                    type="button"
                    onClick={onOpenConnectModal}
                    className="glass-btn-primary mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
                  >
                    <QrCode className="h-3.5 w-3.5" />
                    <span>Connect {activeCompany.shortName} WhatsApp (Scan QR)</span>
                  </button>
                </>
              ) : (
                <>
                  <p className="mt-3 text-sm font-semibold text-white">Waiting for WhatsApp Chat History</p>
                  <p className="mt-1 max-w-xs text-xs leading-relaxed text-slate-400">
                    {activeCompany.shortName} is connected ({companySession.connectedPhone || 'Live'}). Any new incoming or outgoing WhatsApp message will appear here right away. To pull older chats now, re-link once so WhatsApp sends full chat history.
                  </p>
                  <button
                    type="button"
                    disabled={resyncing}
                    onClick={() => void handleReconnectResync()}
                    className="glass-btn-secondary mt-4 inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs font-semibold text-teal-200 whitespace-nowrap"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 text-teal-300 ${resyncing ? 'animate-spin' : ''}`} />
                    <span>{resyncing ? 'Re-linking...' : 'Re-link to Sync Full Chat History'}</span>
                  </button>
                </>
              )}
            </div>
          ) : (
            <div className="max-h-[540px] space-y-2 overflow-y-auto pr-1">
              {chats.map((chat) => {
                const isSelected = selectedJid === chat.jid;
                const intent = getIntentDisplay(chat.intentTag);
                return (
                  <button
                    key={chat.jid}
                    type="button"
                    onClick={() => {
                      setSelectedJid(chat.jid);
                      setDraftMeta(null);
                      setFeedback(null);
                    }}
                    className={`flex w-full items-start gap-3 rounded-2xl p-3 text-left transition-all ${
                      isSelected ? 'glass-active' : 'glass-tile'
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/20 bg-gradient-to-br from-teal-400/30 to-sky-500/30 font-display text-xs font-bold text-teal-100">
                      {getInitials(chat.name)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-white">{chat.name}</span>
                        <span className="shrink-0 font-mono text-[10px] text-slate-400 tabular-nums">
                          {formatChatTime(chat.lastMessageTimestamp)}
                        </span>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-2">
                        <span className="truncate font-mono text-[10px] text-slate-400 tabular-nums">
                          {chat.phone}
                        </span>
                        <div className="flex items-center gap-2 shrink-0">
                          {intent && (
                            <span className={`inline-flex items-center gap-1 text-[10px] font-medium ${intent.textClass}`}>
                              <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${intent.dotClass}`} />
                              {intent.label}
                            </span>
                          )}
                          {chat.unreadCount > 0 && (
                            <span className="font-mono text-[10px] font-bold text-teal-300 tabular-nums">
                              {chat.unreadCount} new
                            </span>
                          )}
                        </div>
                      </div>
                      <p className="mt-1 line-clamp-1 text-xs text-slate-300">
                        {chat.lastMessageFromMe ? <span className="text-teal-300/85">You: </span> : null}
                        {chat.lastMessageText}
                      </p>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Right Pane: Full Live WhatsApp Chat Thread & Reply Composer */}
        <section
          aria-label="Active WhatsApp Conversation"
          className="glass-panel flex min-h-[540px] flex-col justify-between rounded-3xl p-5 lg:col-span-7"
        >
          {activeThread ? (
            <>
              {/* Thread Header */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/25 bg-gradient-to-br from-teal-400/35 to-sky-500/35 font-display text-xs font-bold text-white">
                    {getInitials(activeThread.name)}
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="truncate text-sm font-bold text-white">{activeThread.name}</h3>
                      {(() => {
                        const headerIntent = getIntentDisplay(activeThread.intentTag);
                        if (!headerIntent) return null;
                        return (
                          <span
                            className={`inline-flex items-center gap-1 text-[11px] font-semibold ${headerIntent.textClass}`}
                          >
                            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${headerIntent.dotClass}`} />
                            {headerIntent.label}
                          </span>
                        );
                      })()}
                    </div>
                    <div className="font-mono text-[11px] text-teal-300/85 tabular-nums">
                      {activeThread.phone} · {threadMessages.length} message(s) synced
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="live-chat-lang" className="text-[11px] text-slate-400">
                    AI Language
                  </label>
                  <select
                    id="live-chat-lang"
                    value={replyLanguage}
                    onChange={(e) => setReplyLanguage(e.target.value as ReplyLanguageOption)}
                    className="glass-well rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none"
                  >
                    <option value="Auto" className="bg-[#0b1322] text-slate-100">Auto (BN / EN / HI)</option>
                    <option value="Bengali" className="bg-[#0b1322] text-slate-100">Bengali</option>
                    <option value="English" className="bg-[#0b1322] text-slate-100">English</option>
                    <option value="Hindi" className="bg-[#0b1322] text-slate-100">Hindi</option>
                  </select>
                </div>
              </div>

              {/* Scrollable Conversation Messages */}
              <div className="glass-well my-4 flex-1 space-y-3 overflow-y-auto rounded-2xl p-4 max-h-[380px]">
                {loadingThread ? (
                  <div className="py-12 text-center text-xs text-slate-400">Loading messages...</div>
                ) : threadMessages.length === 0 ? (
                  <div className="py-12 text-center text-xs text-slate-400">
                    No text messages synced in this chat yet. Send a message below to start chatting live on WhatsApp.
                  </div>
                ) : (
                  threadMessages.map((m) => (
                    <div key={m.id} className={`flex ${m.fromMe ? 'justify-end' : 'justify-start'}`}>
                      <div
                        className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 ${
                          m.fromMe ? 'glass-bubble-out rounded-tr-sm' : 'glass-bubble-in rounded-tl-sm'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-3 text-[10px]">
                          <span className={m.fromMe ? 'text-teal-200 font-medium' : 'text-slate-300 font-medium'}>
                            {m.followUpNudge ? (
                              <span className="inline-flex items-center gap-1 text-sky-300">
                                <Clock className="h-3 w-3" />
                                Smart Follow-Up
                              </span>
                            ) : m.autoReplied ? (
                              <span className="inline-flex items-center gap-1">
                                <Bot className="h-3 w-3" />
                                Auto-Reply{m.matchedRuleTitle ? ` · ${m.matchedRuleTitle}` : ''}
                              </span>
                            ) : m.fromMe ? (
                              'You'
                            ) : (
                              m.senderName
                            )}
                          </span>
                          <span className="inline-flex items-center gap-1 font-mono text-slate-300/80 tabular-nums">
                            {formatChatTime(m.timestamp)}
                            {m.fromMe && <CheckCheck className="h-3 w-3 text-teal-300" />}
                          </span>
                        </div>
                        <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed text-slate-50">{m.text}</p>
                      </div>
                    </div>
                  ))
                )}
                <div ref={messagesEndRef} />
              </div>

              {/* Composer with Auto-Reply Brain Gemini Draft + Smart Follow-Up + Live WhatsApp Send */}
              <form onSubmit={handleSendMessage} className="space-y-2.5">
                {draftMeta && (
                  <div data-testid="live-chat-draft-meta" className="font-mono text-[11px] text-slate-300">
                    {draftMeta.isFollowUp ? 'Smart Follow-Up' : 'AI Draft'} ({draftMeta.model}
                    {draftMeta.detectedLanguage
                      ? ` · ${replyLanguage === 'Auto' ? `Auto → ${draftMeta.detectedLanguage}` : draftMeta.detectedLanguage}`
                      : ''}
                    ) ·{' '}
                    <span className="text-teal-300">{draftMeta.rule || 'Catalog Context'}</span>
                    {draftMeta.catalog.length > 0 && (
                      <>
                        {' · '}Catalog: <span className="text-teal-300">{draftMeta.catalog.join(', ')}</span>
                      </>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] text-slate-400">
                    Active Brain: <strong className="text-teal-200">{activeCompany.shortName}</strong>
                  </span>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={drafting || draftingFollowUp || autoSending}
                      onClick={() => void handleDraftSmartFollowUp()}
                      className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      {draftingFollowUp ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin text-sky-300" />
                      ) : (
                        <Clock className="h-3.5 w-3.5 text-sky-300" />
                      )}
                      <span>{draftingFollowUp ? 'Crafting Follow-Up...' : 'Smart Follow-Up'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={drafting || draftingFollowUp || autoSending}
                      onClick={() => void handleDraftAiReply()}
                      className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                    >
                      {drafting ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin text-teal-300" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-teal-300" />
                      )}
                      <span>{drafting ? 'Drafting...' : 'Draft Smart Reply'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={!isConnected || autoSending || drafting || draftingFollowUp}
                      onClick={() => void handleAutoReplyNow()}
                      className="glass-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0"
                    >
                      {autoSending ? (
                        <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Zap className="h-3.5 w-3.5" />
                      )}
                      <span>{autoSending ? 'Auto-Sending...' : 'AI Auto-Send Now'}</span>
                    </button>
                  </div>
                </div>

                <div className="flex items-end gap-2.5">
                  <textarea
                    rows={2}
                    aria-label="Type a WhatsApp message"
                    value={composerText}
                    onChange={(e) => setComposerText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        void handleSendMessage();
                      }
                    }}
                    placeholder={
                      isConnected
                        ? `Write a reply to ${activeThread.name} (Press Enter to send)...`
                        : 'Connect WhatsApp QR in top bar to send live messages...'
                    }
                    className="glass-well flex-1 resize-none rounded-2xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!composerText.trim() || sending || !isConnected}
                    className="glass-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-3 text-xs whitespace-nowrap shrink-0"
                  >
                    <Send className="h-3.5 w-3.5" />
                    <span>{sending ? 'Sending...' : 'Send'}</span>
                  </button>
                </div>
              </form>
            </>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center px-6 py-16 text-center">
              <MessageSquare className="h-9 w-9 text-teal-300/60" />
              <p className="mt-3 text-sm font-semibold text-white">Select a Real WhatsApp Chat</p>
              <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-400">
                Once linked, your synced WhatsApp chats appear on the left. Click any conversation to read full history, draft a product-aware AI answer, or reply live.
              </p>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
