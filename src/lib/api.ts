import type {
  AuditLogEntry,
  AutoReplyRule,
  CatalogItem,
  CompanyKnowledgeBase,
  DispatchProgress,
  DryRunPreviewItem,
  HealthResponse,
  InboxMessage,
  LanguageOption,
  QueueJob,
  ReplyLanguageOption,
  ReplyWatcherMode,
  SafetyConfig,
  WhatsAppChatMessage,
  WhatsAppChatThread,
} from '../shared/types';

async function requestJson<T>(url: string, init?: RequestInit, timeoutMs = 30_000): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, {
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
      ...init,
      signal: init?.signal ?? controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) {
      throw new Error(data.error || `Request failed with status ${res.status}`);
    }
    return data;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new Error(`Request timed out after ${Math.round(timeoutMs / 1000)}s. Please try again.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

export const studioApi = {
  getHealth: (companyId?: string) =>
    requestJson<HealthResponse>(
      companyId ? `/api/health?companyId=${encodeURIComponent(companyId)}` : '/api/health'
    ),

  connectSession: (companyId?: string, forceRefresh = false) =>
    requestJson<{ session: HealthResponse['whatsappWeb']; health: HealthResponse }>('/api/session/connect', {
      method: 'POST',
      body: JSON.stringify({ companyId, forceRefresh }),
    }),

  requestPairingCode: (phone: string, companyId?: string) =>
    requestJson<{ pairingCode: string; phone: string; companyId: string; health: HealthResponse }>(
      '/api/session/pairing-code',
      {
        method: 'POST',
        body: JSON.stringify({ phone, companyId }),
      }
    ),

  disconnectSession: (companyId?: string) =>
    requestJson<{ session: HealthResponse['whatsappWeb']; health: HealthResponse }>('/api/session/disconnect', {
      method: 'POST',
      body: JSON.stringify({ companyId }),
    }),

  updateSettings: (patch: Partial<SafetyConfig>) =>
    requestJson<{ safety: SafetyConfig; health: HealthResponse }>('/api/settings', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  generateMessage: (payload: {
    companyId: string;
    language: LanguageOption;
    offerGoal: string;
    recipientHint?: string;
  }) =>
    requestJson<{ message: string; wordCount: number; emojiCount: number; model: string }>('/api/ai/generate-message', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getQueue: () =>
    requestJson<{
      pending: QueueJob[];
      failed: QueueJob[];
      sent: QueueJob[];
      counts: { pending: number; sent: number; failed: number };
      dispatch: DispatchProgress;
    }>('/api/queue'),

  enqueueJob: (payload: {
    phone: string;
    name?: string;
    message: string;
    mediaPath?: string;
    mediaLabel?: string;
    companyId?: string;
    source?: 'studio' | 'csv' | 'ai_manager';
  }) =>
    requestJson<{ job: QueueJob; health: HealthResponse }>('/api/queue', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  importCsv: (payload: { csvText: string; companyId: string; fallbackMessage?: string }) =>
    requestJson<{
      importedCount: number;
      errors: { lineNumber: number; reason: string }[];
      created: QueueJob[];
      health: HealthResponse;
    }>('/api/queue/import-csv', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  runDryRun: () =>
    requestJson<{
      dryRunAt: string;
      mode: string;
      minDelaySec: number;
      maxDelaySec: number;
      dailyLimit: number;
      sentToday: number;
      remainingDailyQuota: number;
      preview: DryRunPreviewItem[];
      health: HealthResponse;
    }>('/api/queue/dry-run', { method: 'POST' }),

  startLiveDispatch: () =>
    requestJson<{ started: boolean; dispatch: DispatchProgress; health: HealthResponse }>('/api/queue/dispatch', {
      method: 'POST',
    }),

  stopDispatch: () => requestJson<{ stopping: boolean }>('/api/queue/stop', { method: 'POST' }),

  deleteJob: (id: string) =>
    requestJson<{ deleted: boolean; health: HealthResponse }>(`/api/queue/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),

  retryJob: (id: string) =>
    requestJson<{ job: QueueJob; health: HealthResponse }>(`/api/queue/${encodeURIComponent(id)}/retry`, {
      method: 'POST',
    }),

  uploadMedia: (payload: { fileName: string; base64Data: string }) =>
    requestJson<{
      filePath: string;
      fileName: string;
      mediaType: 'image' | 'pdf' | 'video' | 'none';
      sizeBytes: number;
    }>('/api/media/upload', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getInbox: () =>
    requestJson<{
      watcher: {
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
      };
      messages: InboxMessage[];
    }>('/api/inbox'),

  updateWatcher: (patch: {
    enabled?: boolean;
    mode?: ReplyWatcherMode;
    companyId?: string;
    replyLanguageMode?: ReplyLanguageOption;
    followUpEnabled?: boolean;
    followUpDelayMin?: number;
    followUpMaxAttempts?: number;
    pollIntervalSec?: number;
  }) =>
    requestJson<{
      watcher: {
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
      };
      health: HealthResponse;
    }>('/api/watcher', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  processUnreadInbox: () =>
    requestJson<{
      processed: number;
      messages: InboxMessage[];
      watcher: {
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
      };
      health: HealthResponse;
    }>('/api/inbox/process-unread', {
      method: 'POST',
    }),

  simulateIncoming: (payload: {
    phone: string;
    customerName: string;
    incomingText: string;
    companyId: string;
    language: ReplyLanguageOption;
  }) =>
    requestJson<{ message: InboxMessage; messages: InboxMessage[]; health: HealthResponse }>('/api/inbox/simulate', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  draftInboxReply: (id: string, payload: { companyId: string; language: ReplyLanguageOption }) =>
    requestJson<{ message: InboxMessage; model: string; health: HealthResponse }>(
      `/api/inbox/${encodeURIComponent(id)}/draft`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  sendInboxReply: (id: string, replyText: string) =>
    requestJson<{ message: InboxMessage; deliveredReal: boolean; health: HealthResponse }>(
      `/api/inbox/${encodeURIComponent(id)}/send`,
      {
        method: 'POST',
        body: JSON.stringify({ replyText }),
      }
    ),

  getLogs: (date?: string) =>
    requestJson<{
      activeDate: string;
      dates: string[];
      fileName: string;
      entries: AuditLogEntry[];
    }>(date ? `/api/logs?date=${encodeURIComponent(date)}` : '/api/logs'),

  // --- Auto-Reply Brain (Products, Services & Customer-Type Rules) ---
  getKnowledge: (companyId: string) =>
    requestJson<{ knowledge: CompanyKnowledgeBase }>(
      `/api/knowledge?companyId=${encodeURIComponent(companyId)}`
    ),

  saveBusinessNotes: (companyId: string, businessNotes: string) =>
    requestJson<{ knowledge: CompanyKnowledgeBase }>(
      `/api/knowledge/${encodeURIComponent(companyId)}/notes`,
      {
        method: 'PUT',
        body: JSON.stringify({ businessNotes }),
      }
    ),

  addCatalogItem: (
    companyId: string,
    payload: {
      kind: 'product' | 'service';
      name: string;
      priceRange: string;
      details: string;
      keywords: string | string[];
    }
  ) =>
    requestJson<{ item: CatalogItem; knowledge: CompanyKnowledgeBase }>(
      `/api/knowledge/${encodeURIComponent(companyId)}/catalog`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  deleteCatalogItem: (companyId: string, itemId: string) =>
    requestJson<{ knowledge: CompanyKnowledgeBase }>(
      `/api/knowledge/${encodeURIComponent(companyId)}/catalog/${encodeURIComponent(itemId)}`,
      { method: 'DELETE' }
    ),

  addAutoReplyRule: (
    companyId: string,
    payload: {
      customerType: string;
      triggerKeywords: string | string[];
      instruction: string;
      replyTemplate: string;
      language: LanguageOption;
      priority?: number;
    }
  ) =>
    requestJson<{ rule: AutoReplyRule; knowledge: CompanyKnowledgeBase }>(
      `/api/knowledge/${encodeURIComponent(companyId)}/rules`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  toggleAutoReplyRule: (companyId: string, ruleId: string, active: boolean) =>
    requestJson<{ knowledge: CompanyKnowledgeBase }>(
      `/api/knowledge/${encodeURIComponent(companyId)}/rules/${encodeURIComponent(ruleId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ active }),
      }
    ),

  deleteAutoReplyRule: (companyId: string, ruleId: string) =>
    requestJson<{ knowledge: CompanyKnowledgeBase }>(
      `/api/knowledge/${encodeURIComponent(companyId)}/rules/${encodeURIComponent(ruleId)}`,
      { method: 'DELETE' }
    ),

  generateKnowledgePlaybook: (
    companyId: string,
    payload: { ownerBrief: string; language: LanguageOption }
  ) =>
    requestJson<{
      knowledge: CompanyKnowledgeBase;
      addedCatalog: number;
      addedRules: number;
      model: string;
    }>(`/api/knowledge/${encodeURIComponent(companyId)}/generate-playbook`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  testGroundedReply: (payload: {
    companyId: string;
    language: ReplyLanguageOption;
    customerName: string;
    incomingText: string;
  }) =>
    requestJson<{
      reply: string;
      model: string;
      detectedLanguage: LanguageOption;
      matchedRuleTitle?: string;
      matchedCatalogItems: string[];
    }>('/api/ai/draft-reply', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  // --- Live Synced Real WhatsApp Chats (Per-Company Multi-Account) ---
  getRealChats: (companyId: string, search = '', includeGroups = false) => {
    const qs = new URLSearchParams();
    if (companyId) qs.set('companyId', companyId);
    if (search.trim()) qs.set('search', search.trim());
    if (includeGroups) qs.set('includeGroups', 'true');
    const query = qs.toString();
    return requestJson<{
      companyId: string;
      chats: WhatsAppChatThread[];
      totalSynced: number;
      historySyncProgress: number;
      lastSyncedAt?: string;
      session: HealthResponse['whatsappWeb'];
    }>(query ? `/api/chats?${query}` : '/api/chats');
  },

  getRealChatMessages: (jid: string, companyId: string) =>
    requestJson<{ thread: WhatsAppChatThread; messages: WhatsAppChatMessage[] }>(
      `/api/chats/${encodeURIComponent(jid)}/messages?companyId=${encodeURIComponent(companyId)}`
    ),

  sendRealChatMessage: (jid: string, message: string, companyId: string) =>
    requestJson<{
      sent: boolean;
      thread: WhatsAppChatThread | null;
      messages: WhatsAppChatMessage[];
      health: HealthResponse;
    }>(`/api/chats/${encodeURIComponent(jid)}/send`, {
      method: 'POST',
      body: JSON.stringify({ message, companyId }),
    }),

  draftRealChatAiReply: (jid: string, payload: { companyId: string; language?: ReplyLanguageOption }) =>
    requestJson<{
      reply: string;
      model: string;
      detectedLanguage: LanguageOption;
      matchedRuleTitle?: string;
      matchedCatalogItems: string[];
    }>(`/api/chats/${encodeURIComponent(jid)}/draft-ai`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  draftSmartFollowUp: (jid: string, payload: { companyId: string; language?: ReplyLanguageOption }) =>
    requestJson<{
      reply: string;
      model: string;
      detectedLanguage: LanguageOption;
    }>(`/api/chats/${encodeURIComponent(jid)}/follow-up-draft`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendSmartFollowUp: (jid: string, payload: { companyId: string; language?: ReplyLanguageOption }) =>
    requestJson<{
      sent: boolean;
      reply: string;
      model: string;
      detectedLanguage: LanguageOption;
      thread: WhatsAppChatThread | null;
      messages: WhatsAppChatMessage[];
      health: HealthResponse;
    }>(`/api/chats/${encodeURIComponent(jid)}/follow-up-send`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  autoReplyRealChat: (jid: string, payload: { companyId: string; language?: ReplyLanguageOption }) =>
    requestJson<{
      sent: boolean;
      reply: string;
      model: string;
      detectedLanguage: LanguageOption;
      matchedRuleTitle?: string;
      matchedCatalogItems: string[];
      thread: WhatsAppChatThread | null;
      messages: WhatsAppChatMessage[];
      health: HealthResponse;
    }>(`/api/chats/${encodeURIComponent(jid)}/auto-reply`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  autoReplyAllUnreadRealChats: (companyId: string) =>
    requestJson<{
      repliedCount: number;
      totalCandidates: number;
      health: HealthResponse;
    }>('/api/chats/auto-reply-unread', {
      method: 'POST',
      body: JSON.stringify({ companyId }),
    }),
};
