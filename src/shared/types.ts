export type LanguageOption = 'Bengali' | 'English' | 'Hindi';

export type ReplyLanguageOption = 'Auto' | LanguageOption;

export type LeadIntentTag =
  | 'serious_requirement'
  | 'casual_inquiry'
  | 'followup_sent'
  | 'awaiting_reply'
  | 'active';

export type SendingMode = 'whatsapp_web' | 'meta_cloud_api';

export type SessionState = 'disconnected' | 'qr_pending' | 'connected';

export type JobStatus = 'pending' | 'sent' | 'failed';

export type MediaType = 'image' | 'pdf' | 'video' | 'none';

export type ReplyWatcherMode = 'draft_approval' | 'auto_reply';

export interface CompanyPreset {
  id: string;
  name: string;
  shortName: string;
  category: string;
  location: string;
  tagline: string;
  services: string[];
  toneGuidance: string;
  defaultOffer: string;
  sampleMediaLabel: string;
  sampleMediaPath: string;
  sampleMediaType: MediaType;
}

export interface QueueJob {
  id: string;
  phone: string;
  name: string;
  message: string;
  renderedMessage: string;
  mediaPath: string;
  mediaType: MediaType;
  mediaLabel?: string;
  companyId: string;
  status: JobStatus;
  source: 'studio' | 'csv' | 'ai_manager';
  createdAt: string;
  updatedAt: string;
  sentAt?: string;
  modeUsed?: SendingMode;
  error?: string;
  simulatedDelaySec?: number;
}

export interface DryRunPreviewItem {
  jobId: string;
  phone: string;
  name: string;
  renderedMessage: string;
  mediaPath: string;
  mediaType: MediaType;
  estimatedDelaySec: number;
  cumulativeWaitSec: number;
  wordCount: number;
  withinDailyLimit: boolean;
}

export interface SafetyConfig {
  dryRunRequired: boolean;
  minDelaySec: number;
  maxDelaySec: number;
  dailyLimit: number;
  sendingMode: SendingMode;
}

export interface CatalogItem {
  id: string;
  companyId: string;
  kind: 'product' | 'service';
  name: string;
  priceRange: string;
  details: string;
  keywords: string[];
  active: boolean;
}

export interface AutoReplyRule {
  id: string;
  companyId: string;
  customerType: string;
  triggerKeywords: string[];
  instruction: string;
  replyTemplate: string;
  language: LanguageOption;
  priority: number;
  active: boolean;
}

export interface CompanyKnowledgeBase {
  companyId: string;
  businessNotes: string;
  catalog: CatalogItem[];
  rules: AutoReplyRule[];
}

export interface InboxMessage {
  id: string;
  phone: string;
  customerName: string;
  companyId: string;
  language: LanguageOption;
  incomingText: string;
  receivedAt: string;
  unread: boolean;
  status: 'unread' | 'draft_ready' | 'replied';
  draftReply?: string;
  sentReply?: string;
  repliedAt?: string;
  repliedMode?: ReplyWatcherMode;
  matchedRuleTitle?: string;
  matchedCatalogItems?: string[];
}

export type AuditLogEvent =
  | 'enqueue'
  | 'csv_import'
  | 'dry_run'
  | 'sent'
  | 'failed'
  | 'session_change'
  | 'ai_generate'
  | 'auto_reply_draft'
  | 'auto_reply_sent'
  | 'ai_manager_push'
  | 'settings_update';

export interface AuditLogEntry {
  timestamp: string;
  event: AuditLogEvent;
  jobId?: string;
  phone?: string;
  mode?: SendingMode;
  source?: string;
  detail: string;
}

export interface DispatchProgress {
  running: boolean;
  mode: 'idle' | 'dry_run' | 'live';
  total: number;
  processed: number;
  sent: number;
  failed: number;
  currentPhone?: string;
  nextDelaySec?: number;
  startedAt?: string;
  finishedAt?: string;
  lastError?: string;
}

export interface WhatsAppChatMessage {
  id: string;
  chatJid: string;
  fromMe: boolean;
  senderName: string;
  text: string;
  timestamp: number;
  mediaType?: 'image' | 'video' | 'audio' | 'document' | 'sticker' | 'location' | 'text';
  autoReplied?: boolean;
  followUpNudge?: boolean;
  matchedRuleTitle?: string;
}

export interface WhatsAppChatThread {
  jid: string;
  phone: string;
  name: string;
  isGroup: boolean;
  unreadCount: number;
  lastMessageText: string;
  lastMessageFromMe: boolean;
  lastMessageTimestamp: number;
  messageCount: number;
  intentTag?: LeadIntentTag;
}

export interface WhatsAppWebSessionInfo {
  companyId: string;
  status: SessionState;
  profileDir: string;
  runtime: 'baileys_live' | 'disconnected';
  qrDataUrl?: string;
  connectedPhone?: string;
  connectedName?: string;
  connectedAt?: string;
  syncedChatsCount?: number;
  historySyncProgress?: number;
  note: string;
}

export interface HealthResponse {
  ok: boolean;
  service: string;
  port: number;
  localEndpoint: string;
  timestamp: string;
  whatsappWeb: WhatsAppWebSessionInfo;
  whatsappSessions: Record<string, WhatsAppWebSessionInfo>;
  metaCloudApi: {
    configured: boolean;
    apiVersion: string;
    phoneIdConfigured: boolean;
    webhookVerifyConfigured: boolean;
  };
  gemini: {
    configured: boolean;
    model: string;
  };
  activeMode: SendingMode;
  queue: {
    pending: number;
    sent: number;
    failed: number;
  };
  safety: SafetyConfig & {
    sentToday: number;
    remainingToday: number;
    lastDryRunAt?: string;
  };
  watcher: {
    enabled: boolean;
    mode: ReplyWatcherMode;
    companyId: string;
    replyLanguageMode: ReplyLanguageOption;
    followUpEnabled: boolean;
    followUpDelayMin: number;
    followUpMaxAttempts: number;
    followUpsSentCount: number;
    unreadCount: number;
    pollIntervalSec: number;
    lastCheckedAt?: string;
    autoRepliedCount: number;
  };
  dispatch: DispatchProgress;
}
