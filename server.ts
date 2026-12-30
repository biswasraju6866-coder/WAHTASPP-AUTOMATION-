import 'dotenv/config';
import express from 'express';
import crypto from 'node:crypto';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { COMPANY_PRESETS } from './src/shared/presets';
import {
  buildDryRunPreview,
  buildInboundMessageKey,
  clampPollIntervalSec,
  interpolateMessage,
  normalizePhone,
  parseCampaignCsv,
  pickRandomDelaySec,
  shouldAutoReply,
} from './src/shared/automation';
import type {
  DispatchProgress,
  HealthResponse,
  InboxMessage,
  LanguageOption,
  ReplyLanguageOption,
  ReplyWatcherMode,
} from './src/shared/types';
import {
  appendAuditLog,
  countSentToday,
  deleteQueuedJob,
  enqueueJob,
  ensureDirectories,
  getAllJobs,
  listLogDates,
  loadState,
  markJobFailed,
  markJobSent,
  readAuditLogs,
  recordDryRunTimestamp,
  retryFailedJob,
  saveState,
  saveUploadedMedia,
  updateSafetySettings,
} from './server/storage';
import {
  draftInboxReply,
  draftSmartFollowUp,
  GEMINI_MODEL,
  generateCampaignMessage,
  generateKnowledgePlaybook,
  isGeminiConfigured,
} from './server/geminiService';
import {
  addAutoReplyRule,
  addCatalogItem,
  deleteAutoReplyRule,
  deleteCatalogItem,
  getCompanyKnowledge,
  mergeGeneratedPlaybook,
  toggleAutoReplyRule,
  updateBusinessNotes,
} from './server/knowledgeStore';
import { isMetaCloudConfigured, META_API_VERSION, sendViaMetaCloudApi } from './server/metaCloudApi';
import {
  autoReconnectIfAuthExists,
  connectWhatsAppWeb,
  disconnectWhatsAppWeb,
  getAllWhatsAppWebSessions,
  getWhatsAppWebSession,
  registerIncomingWhatsAppHandler,
  requestWhatsAppPairingCode,
  sendViaWhatsAppWeb,
} from './server/whatsappWeb';
import {
  getChatThreadWithMessages,
  getSyncedChatsSummary,
  listAllThreadsWithMessages,
  listSyncedChats,
  markChatRead,
} from './server/whatsappChatStore';
import {
  resolveDispatchSessionCompanyId,
  sanitizeSessionCompanyId,
} from './src/shared/sessionRouting';
import { detectCustomerLanguage } from './src/shared/languageDetect';
import {
  clampFollowUpDelayMin,
  clampFollowUpMaxAttempts,
  evaluateFollowUpEligibility,
} from './src/shared/followUpLogic';

const PORT = Number(process.env.PORT) || 3000;
const IS_PRODUCTION = process.env.NODE_ENV === 'production';

let dispatchProgress: DispatchProgress = {
  running: false,
  mode: 'idle',
  total: 0,
  processed: 0,
  sent: 0,
  failed: 0,
};

let stopDispatchRequested = false;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseReplyLanguageParam(raw: unknown, fallback: ReplyLanguageOption = 'Auto'): ReplyLanguageOption {
  if (raw === 'Auto' || raw === 'Bengali' || raw === 'English' || raw === 'Hindi') {
    return raw;
  }
  return fallback;
}

function timingSafeEquals(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function buildHealthSnapshot(focusCompanyId?: string): HealthResponse {
  const state = loadState();
  const jobs = getAllJobs();
  const sentToday = countSentToday();
  const allSessions = getAllWhatsAppWebSessions();
  const activeCompanyId = sanitizeSessionCompanyId(focusCompanyId || state.watcher.companyId);
  const waSession = allSessions[activeCompanyId] ?? getWhatsAppWebSession(activeCompanyId);
  const unreadCount = state.inbox.filter((m) => m.status !== 'replied').length;

  return {
    ok: true,
    service: 'WhatsApp Automation Agent & Business Campaign Studio',
    port: PORT,
    localEndpoint: `http://127.0.0.1:${PORT}`,
    timestamp: new Date().toISOString(),
    whatsappWeb: waSession,
    whatsappSessions: allSessions,
    metaCloudApi: {
      configured: isMetaCloudConfigured(),
      apiVersion: META_API_VERSION,
      phoneIdConfigured: Boolean(process.env.WHATSAPP_PHONE_ID?.trim()),
      webhookVerifyConfigured: Boolean(process.env.WHATSAPP_VERIFY_TOKEN?.trim()),
    },
    gemini: {
      configured: isGeminiConfigured(),
      model: GEMINI_MODEL,
    },
    activeMode: state.safety.sendingMode,
    queue: {
      pending: jobs.pending.length,
      sent: jobs.sent.length,
      failed: jobs.failed.length,
    },
    safety: {
      ...state.safety,
      sentToday,
      remainingToday: Math.max(0, state.safety.dailyLimit - sentToday),
      lastDryRunAt: state.lastDryRunAt,
    },
    watcher: {
      enabled: state.watcher.enabled,
      mode: state.watcher.mode,
      companyId: state.watcher.companyId,
      replyLanguageMode: state.watcher.replyLanguageMode ?? 'Auto',
      followUpEnabled: state.watcher.followUpEnabled ?? true,
      followUpDelayMin: state.watcher.followUpDelayMin ?? 15,
      followUpMaxAttempts: state.watcher.followUpMaxAttempts ?? 1,
      followUpsSentCount: state.watcher.followUpsSentCount ?? 0,
      pollIntervalSec: state.watcher.pollIntervalSec,
      lastCheckedAt: state.watcher.lastCheckedAt,
      autoRepliedCount: state.watcher.autoRepliedCount,
      unreadCount,
    },
    dispatch: { ...dispatchProgress },
  };
}

/**
 * Core real-time inbound message processor.
 * Called automatically on real Baileys incoming WhatsApp messages, Meta Cloud API webhooks,
 * and dashboard incoming test triggers.
 */
async function handleInboundCustomerMessage(params: {
  phone: string;
  jid?: string;
  messageId?: string;
  customerName: string;
  incomingText: string;
  companyId?: string;
  language?: ReplyLanguageOption;
  channel: 'whatsapp_web' | 'meta_cloud_api' | 'simulation';
}): Promise<InboxMessage> {
  const state = loadState();
  let normalizedPhone = params.phone;
  try {
    normalizedPhone = normalizePhone(params.phone);
  } catch {
    normalizedPhone = params.phone || params.jid || 'Unknown';
  }

  const companyId = params.companyId || state.watcher.companyId;
  const threadCtx = params.jid ? getChatThreadWithMessages(params.jid, companyId) : null;
  const recentHistory = threadCtx
    ? threadCtx.messages.slice(-12, -1).map((m) => ({ fromMe: m.fromMe, text: m.text }))
    : undefined;
  const recentCustomerTexts = (recentHistory ?? []).filter((m) => !m.fromMe).map((m) => m.text);

  const requestedLang: ReplyLanguageOption =
    params.language ?? state.watcher.replyLanguageMode ?? 'Auto';
  const language: LanguageOption =
    requestedLang === 'Auto'
      ? detectCustomerLanguage(params.incomingText, recentCustomerTexts)
      : requestedLang;

  // Use unique WhatsApp/Meta messageId for deduplication so customers who message "Hello" or "Price?" again ALWAYS get an auto-reply!
  const dedupKey = params.messageId
    ? `msg_id::${params.messageId}`
    : buildInboundMessageKey(normalizedPhone, `${params.incomingText}::${Math.floor(Date.now() / 15000)}`);
  const seenKeys = new Set(state.processedMessageKeys);

  const newMsg: InboxMessage = {
    id: `msg_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    phone: normalizedPhone,
    customerName: params.customerName.trim() || normalizedPhone,
    companyId,
    language,
    incomingText: params.incomingText.trim(),
    receivedAt: new Date().toISOString(),
    unread: true,
    status: 'unread',
  };

  state.watcher.lastCheckedAt = new Date().toISOString();

  if (state.watcher.enabled && isGeminiConfigured()) {
    try {
      const knowledge = getCompanyKnowledge(companyId);

      const drafted = await draftInboxReply({
        companyId,
        language: requestedLang,
        customerName: newMsg.customerName,
        incomingText: newMsg.incomingText,
        knowledge,
        recentHistory,
      });

      newMsg.language = drafted.detectedLanguage;
      newMsg.draftReply = drafted.reply;
      newMsg.matchedRuleTitle = drafted.matchedRuleTitle;
      newMsg.matchedCatalogItems = drafted.matchedCatalogItems;

      const allowAutoSend = shouldAutoReply({
        watcherEnabled: state.watcher.enabled,
        mode: state.watcher.mode,
        incomingText: newMsg.incomingText,
        dedupKey,
        alreadyProcessedKeys: seenKeys,
      });

      if (allowAutoSend) {
        let deliveredChannel: 'whatsapp_web' | 'meta_cloud_api' = state.safety.sendingMode;

        if (params.channel === 'meta_cloud_api' && isMetaCloudConfigured()) {
          await sendViaMetaCloudApi({ phone: normalizedPhone, message: drafted.reply });
          deliveredChannel = 'meta_cloud_api';
        } else if (params.channel === 'whatsapp_web' && getWhatsAppWebSession(companyId).status === 'connected') {
          await sleep(1000);
          await sendViaWhatsAppWeb({
            companyId,
            phone: normalizedPhone,
            jid: params.jid,
            message: drafted.reply,
            autoReplied: true,
            matchedRuleTitle: drafted.matchedRuleTitle,
          });
          deliveredChannel = 'whatsapp_web';
        } else if (params.channel === 'simulation') {
          deliveredChannel = state.safety.sendingMode;
        }

        newMsg.sentReply = drafted.reply;
        newMsg.status = 'replied';
        newMsg.unread = false;
        newMsg.repliedAt = new Date().toISOString();
        newMsg.repliedMode = 'auto_reply';
        state.watcher.autoRepliedCount = (state.watcher.autoRepliedCount || 0) + 1;
        state.processedMessageKeys = [...state.processedMessageKeys.slice(-499), dedupKey];

        appendAuditLog({
          event: 'auto_reply_sent',
          phone: newMsg.phone,
          mode: deliveredChannel,
          source: params.channel === 'meta_cloud_api' ? 'meta_webhook' : 'inbox_watcher',
          detail: `Auto-Reply Mode automatically answered ${newMsg.customerName} (${newMsg.phone}) in ${language} via ${drafted.model}${drafted.matchedRuleTitle ? ` [Rule: ${drafted.matchedRuleTitle}]` : ''}.`,
        });
      } else {
        newMsg.status = 'draft_ready';
        appendAuditLog({
          event: 'auto_reply_draft',
          phone: newMsg.phone,
          source: 'inbox_watcher',
          detail: `Draft Approval Mode prepared Gemini reply for ${newMsg.customerName}.`,
        });
      }
    } catch (err) {
      appendAuditLog({
        event: 'failed',
        phone: newMsg.phone,
        source: 'inbox_watcher',
        detail: `Auto-reply failed for ${newMsg.customerName}: ${err instanceof Error ? err.message : 'Unknown error'}`,
      });
    }
  }

  state.inbox.unshift(newMsg);
  if (state.inbox.length > 200) {
    state.inbox = state.inbox.slice(0, 200);
  }
  saveState(state);
  return newMsg;
}

async function runLiveDispatchWorker(): Promise<void> {
  const state = loadState();
  const { pending } = getAllJobs();
  const sentToday = countSentToday();
  const remainingQuota = Math.max(0, state.safety.dailyLimit - sentToday);
  const batch = pending.slice(0, remainingQuota);

  stopDispatchRequested = false;
  dispatchProgress = {
    running: true,
    mode: 'live',
    total: batch.length,
    processed: 0,
    sent: 0,
    failed: 0,
    startedAt: new Date().toISOString(),
  };

  for (let i = 0; i < batch.length; i++) {
    if (stopDispatchRequested) {
      dispatchProgress.lastError = 'Dispatch paused by operator.';
      break;
    }

    const job = batch[i];
    const delaySec = i === 0 ? 0 : pickRandomDelaySec(state.safety.minDelaySec, state.safety.maxDelaySec);
    dispatchProgress.currentPhone = job.phone;
    dispatchProgress.nextDelaySec = delaySec;

    if (delaySec > 0) {
      const waitMs = delaySec * 1000;
      const steps = Math.max(1, Math.ceil(waitMs / 500));
      for (let s = 0; s < steps; s++) {
        if (stopDispatchRequested) break;
        await sleep(waitMs / steps);
      }
      if (stopDispatchRequested) {
        dispatchProgress.lastError = 'Dispatch paused by operator.';
        break;
      }
    }

    const rendered = interpolateMessage(job.message, job.name);
    const activeMode = state.safety.sendingMode;

    try {
      if (activeMode === 'meta_cloud_api') {
        await sendViaMetaCloudApi({
          phone: job.phone,
          message: rendered,
          mediaPath: job.mediaPath || undefined,
          mediaType: job.mediaType,
        });
      } else {
        const targetSessionCompanyId =
          resolveDispatchSessionCompanyId(job.companyId, getAllWhatsAppWebSessions(), true) ?? job.companyId;
        await sendViaWhatsAppWeb({
          companyId: targetSessionCompanyId,
          phone: job.phone,
          message: rendered,
          mediaPath: job.mediaPath || undefined,
        });
      }
      markJobSent(job, activeMode, delaySec);
      dispatchProgress.sent += 1;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unknown delivery error';
      markJobFailed(job, activeMode, msg);
      dispatchProgress.failed += 1;
      dispatchProgress.lastError = msg;
    }

    dispatchProgress.processed += 1;
  }

  dispatchProgress.running = false;
  dispatchProgress.mode = 'idle';
  dispatchProgress.currentPhone = undefined;
  dispatchProgress.nextDelaySec = undefined;
  dispatchProgress.finishedAt = new Date().toISOString();
}

async function createApp() {
  ensureDirectories();
  loadState();

  // Wire real-time WhatsApp incoming DM events directly to each linked company's own Gemini Auto-Reply Brain
  registerIncomingWhatsAppHandler(async (incoming) => {
    await handleInboundCustomerMessage({
      companyId: incoming.companyId,
      phone: incoming.phone,
      jid: incoming.jid,
      messageId: incoming.messageId,
      customerName: incoming.pushName,
      incomingText: incoming.text,
      channel: 'whatsapp_web',
    });
  });

  // Auto-reconnect all previously linked WhatsApp company sessions
  void autoReconnectIfAuthExists();

  // 24/7 Smart Follow-Up Scheduler: nudges silent customer leads after followUpDelayMin to qualify true intent
  let followUpSweepRunning = false;
  const runSmartFollowUpSweep = async () => {
    if (followUpSweepRunning || !isGeminiConfigured()) return;
    const state = loadState();
    if (!state.watcher.enabled || state.watcher.mode !== 'auto_reply' || !state.watcher.followUpEnabled) {
      return;
    }

    followUpSweepRunning = true;
    try {
      const sessions = getAllWhatsAppWebSessions();
      const connectedCompanyIds = Object.entries(sessions)
        .filter(([, s]) => s.status === 'connected')
        .map(([id]) => id);
      if (connectedCompanyIds.length === 0) return;

      let sentThisTick = 0;
      const maxPerTick = 3;

      for (const companyId of connectedCompanyIds) {
        if (sentThisTick >= maxPerTick) break;
        const threads = listAllThreadsWithMessages(companyId);
        const knowledge = getCompanyKnowledge(companyId);

        for (const item of threads) {
          if (sentThisTick >= maxPerTick) break;
          const check = evaluateFollowUpEligibility({
            isGroup: item.thread.isGroup,
            messages: item.messages,
            delayMin: state.watcher.followUpDelayMin ?? 15,
            maxAttempts: state.watcher.followUpMaxAttempts ?? 1,
          });
          if (!check.eligible) continue;

          try {
            const drafted = await draftSmartFollowUp({
              companyId,
              language: state.watcher.replyLanguageMode ?? 'Auto',
              customerName: item.thread.name,
              attemptNumber: check.attemptNumber,
              minutesSilent: check.minutesSilent,
              knowledge,
              recentHistory: item.messages.slice(-6).map((m) => ({ fromMe: m.fromMe, text: m.text })),
            });

            await sendViaWhatsAppWeb({
              companyId,
              phone: item.thread.phone,
              jid: item.thread.jid,
              message: drafted.reply,
              autoReplied: true,
              followUpNudge: true,
              matchedRuleTitle: `Smart Follow-Up #${check.attemptNumber}`,
            });

            state.watcher.followUpsSentCount = (state.watcher.followUpsSentCount || 0) + 1;
            state.watcher.lastCheckedAt = new Date().toISOString();
            saveState(state);

            appendAuditLog({
              event: 'auto_reply_sent',
              phone: item.thread.phone,
              mode: 'whatsapp_web',
              source: 'smart_followup',
              detail: `[${companyId}] Smart Follow-Up #${check.attemptNumber} sent to silent lead ${item.thread.name} (${item.thread.phone}) in ${drafted.detectedLanguage} after ${check.minutesSilent}m.`,
            });

            sentThisTick += 1;
            if (sentThisTick < maxPerTick) {
              await sleep(2500);
            }
          } catch (err) {
            appendAuditLog({
              event: 'failed',
              phone: item.thread.phone,
              mode: 'whatsapp_web',
              source: 'smart_followup',
              detail: `[${companyId}] Smart Follow-Up failed for ${item.thread.name}: ${err instanceof Error ? err.message : 'Unknown error'}`,
            });
          }
        }
      }
    } finally {
      followUpSweepRunning = false;
    }
  };

  setInterval(() => {
    void runSmartFollowUpSweep();
  }, 60_000);

  const app = express();
  app.use(express.json({ limit: '20mb' }));

  // --- Health & AI Manager Discovery Endpoint ---
  app.get('/api/health', (req, res) => {
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : undefined;
    res.json(buildHealthSnapshot(companyId));
  });

  app.get('/api/presets', (_req, res) => {
    res.json({ presets: COMPANY_PRESETS });
  });

  // --- Real WhatsApp Web Multi-Device Session Controls (Per-Company Multi-Account) ---
  app.post('/api/session/connect', async (req, res) => {
    try {
      const companyId = sanitizeSessionCompanyId(
        typeof req.body?.companyId === 'string' ? req.body.companyId : undefined
      );
      const forceRefresh = Boolean(req.body?.forceRefresh);
      const session = await connectWhatsAppWeb(companyId, forceRefresh);
      res.json({ session, health: buildHealthSnapshot(companyId) });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to connect WhatsApp Web.' });
    }
  });

  app.post('/api/session/pairing-code', async (req, res) => {
    try {
      const phone = String(req.body?.phone ?? '');
      const companyId = sanitizeSessionCompanyId(
        typeof req.body?.companyId === 'string' ? req.body.companyId : undefined
      );
      const result = await requestWhatsAppPairingCode(phone, companyId);
      res.json({ ...result, health: buildHealthSnapshot(companyId) });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to generate pairing code.' });
    }
  });

  app.post('/api/session/disconnect', async (req, res) => {
    const companyId = sanitizeSessionCompanyId(
      typeof req.body?.companyId === 'string' ? req.body.companyId : undefined
    );
    const session = await disconnectWhatsAppWeb(companyId, true);
    res.json({ session, health: buildHealthSnapshot(companyId) });
  });

  // --- Official Meta WhatsApp Cloud API v20.0 Incoming Webhook (24/7 Automatic Replies) ---
  app.get('/api/webhook/meta', (req, res) => {
    const mode = String(req.query['hub.mode'] ?? '');
    const token = String(req.query['hub.verify_token'] ?? '');
    const challenge = String(req.query['hub.challenge'] ?? '');
    const expected = process.env.WHATSAPP_VERIFY_TOKEN?.trim() || '';

    if (mode === 'subscribe' && expected && token && timingSafeEquals(token, expected)) {
      res.status(200).send(challenge);
      return;
    }
    res.status(403).json({ error: 'Webhook verification failed. Check WHATSAPP_VERIFY_TOKEN in .env.' });
  });

  app.post('/api/webhook/meta', async (req, res) => {
    // Always acknowledge Meta quickly, then process messages
    const entries = Array.isArray(req.body?.entry) ? req.body.entry : [];
    const processedIds: string[] = [];

    for (const entry of entries) {
      const changes = Array.isArray(entry?.changes) ? entry.changes : [];
      for (const change of changes) {
        const value = change?.value;
        const contacts = Array.isArray(value?.contacts) ? value.contacts : [];
        const messages = Array.isArray(value?.messages) ? value.messages : [];

        for (const msg of messages) {
          const from = typeof msg?.from === 'string' ? msg.from : '';
          const textBody = typeof msg?.text?.body === 'string' ? msg.text.body : '';
          if (!from || !textBody) continue;

          const contactName =
            contacts.find((c: { wa_id?: string }) => c?.wa_id === from)?.profile?.name || `+${from}`;
          const saved = await handleInboundCustomerMessage({
            phone: `+${from.replace(/\D/g, '')}`,
            customerName: String(contactName),
            incomingText: textBody,
            channel: 'meta_cloud_api',
          });
          processedIds.push(saved.id);
        }
      }
    }

    res.status(200).json({ ok: true, processed: processedIds.length });
  });

  // --- Safety & Mode Settings ---
  app.patch('/api/settings', (req, res) => {
    try {
      const safety = updateSafetySettings(req.body ?? {});
      res.json({ safety, health: buildHealthSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid settings payload.' });
    }
  });

  // --- Gemini AI Copywriter & Reply Drafting ---
  app.post('/api/ai/generate-message', async (req, res) => {
    try {
      const { companyId, language, offerGoal, recipientHint } = req.body ?? {};
      const validLang: LanguageOption =
        language === 'Bengali' || language === 'Hindi' || language === 'English' ? language : 'Bengali';

      const result = await generateCampaignMessage({
        companyId: typeof companyId === 'string' ? companyId : COMPANY_PRESETS[0].id,
        language: validLang,
        offerGoal: typeof offerGoal === 'string' ? offerGoal : '',
        recipientHint: typeof recipientHint === 'string' ? recipientHint : undefined,
      });

      appendAuditLog({
        event: 'ai_generate',
        source: 'studio',
        detail: `Generated ${validLang} WhatsApp draft (${result.wordCount} words, ${result.emojiCount} emojis) using ${result.model}.`,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate AI campaign message.';
      const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/ai/draft-reply', async (req, res) => {
    try {
      const { companyId, language, customerName, incomingText } = req.body ?? {};
      if (typeof incomingText !== 'string' || !incomingText.trim()) {
        res.status(400).json({ error: 'incomingText is required.' });
        return;
      }
      const requestedLang = parseReplyLanguageParam(language, 'Auto');

      const result = await draftInboxReply({
        companyId: typeof companyId === 'string' ? companyId : COMPANY_PRESETS[0].id,
        language: requestedLang,
        customerName: typeof customerName === 'string' && customerName.trim() ? customerName.trim() : 'Client',
        incomingText: incomingText.trim(),
        knowledge: getCompanyKnowledge(typeof companyId === 'string' ? companyId : COMPANY_PRESETS[0].id),
      });

      appendAuditLog({
        event: 'auto_reply_draft',
        source: 'inbox_watcher',
        detail: `Drafted ${result.detectedLanguage} reply (${requestedLang === 'Auto' ? 'Auto-detected' : 'Manual'}) for ${customerName || 'Client'} using ${result.model}.`,
      });

      res.json(result);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to draft AI reply.';
      const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  // --- Auto-Reply Brain: Products, Services & Customer-Type Rules ---
  app.get('/api/knowledge', (req, res) => {
    const companyId = typeof req.query.companyId === 'string' ? req.query.companyId : COMPANY_PRESETS[0].id;
    res.json({ knowledge: getCompanyKnowledge(companyId) });
  });

  app.put('/api/knowledge/:companyId/notes', (req, res) => {
    const knowledge = updateBusinessNotes(req.params.companyId, String(req.body?.businessNotes ?? ''));
    res.json({ knowledge });
  });

  app.post('/api/knowledge/:companyId/catalog', (req, res) => {
    try {
      const result = addCatalogItem(req.params.companyId, {
        kind: req.body?.kind === 'service' ? 'service' : 'product',
        name: String(req.body?.name ?? ''),
        priceRange: typeof req.body?.priceRange === 'string' ? req.body.priceRange : '',
        details: String(req.body?.details ?? ''),
        keywords: req.body?.keywords,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not add catalog item.' });
    }
  });

  app.delete('/api/knowledge/:companyId/catalog/:itemId', (req, res) => {
    const knowledge = deleteCatalogItem(req.params.companyId, req.params.itemId);
    res.json({ knowledge });
  });

  app.post('/api/knowledge/:companyId/rules', (req, res) => {
    try {
      const result = addAutoReplyRule(req.params.companyId, {
        customerType: String(req.body?.customerType ?? ''),
        triggerKeywords: req.body?.triggerKeywords,
        instruction: String(req.body?.instruction ?? ''),
        replyTemplate: typeof req.body?.replyTemplate === 'string' ? req.body.replyTemplate : '',
        language: req.body?.language,
        priority: req.body?.priority,
      });
      res.status(201).json(result);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not add auto-reply rule.' });
    }
  });

  app.patch('/api/knowledge/:companyId/rules/:ruleId', (req, res) => {
    const knowledge = toggleAutoReplyRule(req.params.companyId, req.params.ruleId, Boolean(req.body?.active));
    res.json({ knowledge });
  });

  app.delete('/api/knowledge/:companyId/rules/:ruleId', (req, res) => {
    const knowledge = deleteAutoReplyRule(req.params.companyId, req.params.ruleId);
    res.json({ knowledge });
  });

  app.post('/api/knowledge/:companyId/generate-playbook', async (req, res) => {
    try {
      const ownerBrief = String(req.body?.ownerBrief ?? '').trim();
      if (!ownerBrief || ownerBrief.length < 8) {
        res.status(400).json({
          error: 'Describe your products, services, or customer types in a sentence or two first.',
        });
        return;
      }
      if (ownerBrief.length > 3000) {
        res.status(400).json({
          error: 'Brief is too long (maximum 3000 characters).',
        });
        return;
      }

      const validLang: LanguageOption =
        req.body?.language === 'Bengali' || req.body?.language === 'Hindi' || req.body?.language === 'English'
          ? req.body.language
          : 'Bengali';

      const generated = await generateKnowledgePlaybook({
        companyId: req.params.companyId,
        language: validLang,
        ownerBrief,
      });

      const merged = mergeGeneratedPlaybook(req.params.companyId, {
        catalogItems: generated.catalogItems,
        rules: generated.rules,
      });

      // Automatically activate this company's Brain for live 24/7 WhatsApp Auto-Reply
      const currentState = loadState();
      if (COMPANY_PRESETS.some((p) => p.id === req.params.companyId)) {
        currentState.watcher.companyId = req.params.companyId;
        currentState.watcher.enabled = true;
        currentState.watcher.mode = 'auto_reply';
        saveState(currentState);
      }

      appendAuditLog({
        event: 'ai_generate',
        source: 'auto_reply_brain',
        detail: `Generated ${merged.addedCatalog} product/service item(s) and ${merged.addedRules} customer auto-reply rule(s) via ${generated.model}.`,
      });

      res.status(201).json({
        ...merged,
        model: generated.model,
        watcher: currentState.watcher,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to generate auto-reply playbook.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({ error: message });
    }
  });

  // --- Queue CRUD + D:\AI MANAGER Integration Endpoint ---
  app.get('/api/queue', (_req, res) => {
    const jobs = getAllJobs();
    res.json({
      ...jobs,
      counts: {
        pending: jobs.pending.length,
        sent: jobs.sent.length,
        failed: jobs.failed.length,
      },
      dispatch: dispatchProgress,
    });
  });

  app.post('/api/queue', (req, res) => {
    try {
      const body = req.body ?? {};

      if (Array.isArray(body.jobs)) {
        const created = [];
        const errors: { index: number; error: string }[] = [];
        for (let i = 0; i < body.jobs.length; i++) {
          const item = body.jobs[i] ?? {};
          try {
            created.push(
              enqueueJob({
                phone: String(item.phone ?? ''),
                name: typeof item.name === 'string' ? item.name : undefined,
                message: String(item.message ?? ''),
                mediaPath:
                  typeof item.mediaPath === 'string'
                    ? item.mediaPath
                    : typeof item.media === 'string'
                      ? item.media
                      : '',
                mediaLabel: typeof item.mediaLabel === 'string' ? item.mediaLabel : undefined,
                companyId: typeof item.companyId === 'string' ? item.companyId : undefined,
                source: item.source === 'ai_manager' || body.source === 'ai_manager' ? 'ai_manager' : 'studio',
              })
            );
          } catch (err) {
            errors.push({ index: i, error: err instanceof Error ? err.message : 'Invalid job entry.' });
          }
        }
        res.status(201).json({ created, errors, health: buildHealthSnapshot() });
        return;
      }

      const job = enqueueJob({
        phone: String(body.phone ?? ''),
        name: typeof body.name === 'string' ? body.name : undefined,
        message: String(body.message ?? ''),
        mediaPath:
          typeof body.mediaPath === 'string' ? body.mediaPath : typeof body.media === 'string' ? body.media : '',
        mediaLabel: typeof body.mediaLabel === 'string' ? body.mediaLabel : undefined,
        companyId: typeof body.companyId === 'string' ? body.companyId : undefined,
        source:
          body.source === 'ai_manager' || body.source === 'csv' || body.source === 'studio' ? body.source : 'studio',
      });

      res.status(201).json({ job, health: buildHealthSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to add job to queue.' });
    }
  });

  app.post('/api/queue/import-csv', (req, res) => {
    try {
      const { csvText, companyId, fallbackMessage } = req.body ?? {};
      if (typeof csvText !== 'string' || !csvText.trim()) {
        res.status(400).json({ error: 'CSV content is required.' });
        return;
      }

      const parsed = parseCampaignCsv(csvText, typeof fallbackMessage === 'string' ? fallbackMessage : '');
      const created = parsed.rows.map((row) =>
        enqueueJob({
          phone: row.phone,
          name: row.name,
          message: row.message,
          mediaPath: row.mediaPath,
          companyId: typeof companyId === 'string' ? companyId : COMPANY_PRESETS[0].id,
          source: 'csv',
        })
      );

      appendAuditLog({
        event: 'csv_import',
        source: 'csv',
        detail: `Imported ${created.length} contacts from CSV (${parsed.errors.length} skipped).`,
      });

      res.status(201).json({
        importedCount: created.length,
        errors: parsed.errors,
        created,
        health: buildHealthSnapshot(),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'CSV import failed.' });
    }
  });

  app.post('/api/queue/dry-run', (_req, res) => {
    const state = loadState();
    const { pending } = getAllJobs();
    const sentToday = countSentToday();
    const remainingDailyQuota = Math.max(0, state.safety.dailyLimit - sentToday);

    const preview = buildDryRunPreview(pending, {
      minDelaySec: state.safety.minDelaySec,
      maxDelaySec: state.safety.maxDelaySec,
      remainingDailyQuota,
    });

    const dryRunAt = recordDryRunTimestamp();
    appendAuditLog({
      event: 'dry_run',
      mode: state.safety.sendingMode,
      source: 'studio',
      detail: `Dry-Run Preview verified for ${preview.length} queued message(s) (daily quota remaining: ${remainingDailyQuota}).`,
    });

    res.json({
      dryRunAt,
      mode: state.safety.sendingMode,
      minDelaySec: state.safety.minDelaySec,
      maxDelaySec: state.safety.maxDelaySec,
      dailyLimit: state.safety.dailyLimit,
      sentToday,
      remainingDailyQuota,
      preview,
      health: buildHealthSnapshot(),
    });
  });

  app.post('/api/queue/dispatch', (_req, res) => {
    if (dispatchProgress.running) {
      res.status(409).json({ error: 'A live dispatch batch is already running.' });
      return;
    }

    const state = loadState();
    const { pending } = getAllJobs();
    if (pending.length === 0) {
      res.status(400).json({ error: 'No pending messages in queue/ to send.' });
      return;
    }

    if (state.safety.dryRunRequired && !state.lastDryRunAt) {
      res.status(400).json({
        error: 'Mandatory Dry-Run Preview must be executed before live sending.',
      });
      return;
    }

    const sentToday = countSentToday();
    if (sentToday >= state.safety.dailyLimit) {
      res.status(429).json({
        error: `Daily anti-ban limit reached (${sentToday}/${state.safety.dailyLimit}). Increase cap or resume tomorrow.`,
      });
      return;
    }

    const anyConnectedSession = Object.values(getAllWhatsAppWebSessions()).some((s) => s.status === 'connected');
    if (state.safety.sendingMode === 'whatsapp_web' && !anyConnectedSession) {
      res.status(400).json({
        error: 'No WhatsApp account is connected yet. Open WhatsApp Accounts and scan a live QR code first.',
      });
      return;
    }

    if (state.safety.sendingMode === 'meta_cloud_api' && !isMetaCloudConfigured()) {
      res.status(400).json({
        error: 'Meta Cloud API is selected, but WHATSAPP_TOKEN / WHATSAPP_PHONE_ID are not set in .env.',
      });
      return;
    }

    void runLiveDispatchWorker();

    res.status(202).json({
      started: true,
      dispatch: dispatchProgress,
      health: buildHealthSnapshot(),
    });
  });

  app.post('/api/queue/stop', (_req, res) => {
    stopDispatchRequested = true;
    res.json({ stopping: true, dispatch: dispatchProgress });
  });

  app.delete('/api/queue/:id', (req, res) => {
    try {
      const deleted = deleteQueuedJob(req.params.id);
      if (!deleted) {
        res.status(404).json({ error: 'Job not found in queue/.' });
        return;
      }
      res.json({ deleted: true, health: buildHealthSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid job ID.' });
    }
  });

  app.post('/api/queue/:id/retry', (req, res) => {
    try {
      const retried = retryFailedJob(req.params.id);
      if (!retried) {
        res.status(404).json({ error: 'Job not found in queue/.' });
        return;
      }
      res.json({ job: retried, health: buildHealthSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to retry job.' });
    }
  });

  // --- Media Attachment Upload ---
  app.post('/api/media/upload', (req, res) => {
    try {
      const { fileName, base64Data } = req.body ?? {};
      if (typeof fileName !== 'string' || typeof base64Data !== 'string') {
        res.status(400).json({ error: 'fileName and base64Data are required.' });
        return;
      }
      const saved = saveUploadedMedia(fileName, base64Data);
      res.status(201).json(saved);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Media upload failed.' });
    }
  });

  // --- Live Synced Real WhatsApp Chats (Per-Company Isolated) ---
  app.get('/api/chats', (req, res) => {
    const state = loadState();
    const companyId = sanitizeSessionCompanyId(
      typeof req.query.companyId === 'string' ? req.query.companyId : state.watcher.companyId
    );
    const search = typeof req.query.search === 'string' ? req.query.search : '';
    const includeGroups = req.query.includeGroups === 'true';
    const chats = listSyncedChats(search, includeGroups, companyId);
    const summary = getSyncedChatsSummary(companyId);
    res.json({
      companyId,
      chats,
      totalSynced: summary.dmCount,
      historySyncProgress: summary.historySyncProgress,
      lastSyncedAt: summary.lastSyncedAt,
      session: getWhatsAppWebSession(companyId),
    });
  });

  app.get('/api/chats/:jid/messages', (req, res) => {
    const state = loadState();
    const companyId = sanitizeSessionCompanyId(
      typeof req.query.companyId === 'string' ? req.query.companyId : state.watcher.companyId
    );
    const jid = decodeURIComponent(req.params.jid || '').trim();
    if (!jid || !jid.includes('@')) {
      res.status(400).json({ error: 'Valid WhatsApp chat JID is required.' });
      return;
    }
    markChatRead(jid, companyId);
    const found = getChatThreadWithMessages(jid, companyId);
    if (!found) {
      res.status(404).json({ error: 'Chat not found in synced history for this WhatsApp account.' });
      return;
    }
    res.json(found);
  });

  app.post('/api/chats/:jid/send', async (req, res) => {
    try {
      const state = loadState();
      const companyId = sanitizeSessionCompanyId(
        typeof req.body?.companyId === 'string' ? req.body.companyId : state.watcher.companyId
      );
      const jid = decodeURIComponent(req.params.jid || '').trim();
      const message = String(req.body?.message ?? '').trim();
      if (!jid || !jid.includes('@')) {
        res.status(400).json({ error: 'Valid WhatsApp chat JID is required.' });
        return;
      }
      if (!message || message.length > 4000) {
        res.status(400).json({ error: 'Message text is required (max 4000 characters).' });
        return;
      }

      const existing = getChatThreadWithMessages(jid, companyId);
      const phone = existing?.thread.phone || jid.split('@')[0];

      await sendViaWhatsAppWeb({
        companyId,
        phone,
        jid,
        message,
      });

      appendAuditLog({
        event: 'sent',
        phone,
        mode: 'whatsapp_web',
        source: 'live_chat',
        detail: `[${companyId}] Sent live WhatsApp chat message to ${existing?.thread.name || phone}.`,
      });

      const updated = getChatThreadWithMessages(jid, companyId);
      res.json({
        sent: true,
        thread: updated?.thread ?? null,
        messages: updated?.messages ?? [],
        health: buildHealthSnapshot(companyId),
      });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to send WhatsApp message.' });
    }
  });

  app.post('/api/chats/:jid/draft-ai', async (req, res) => {
    try {
      const state = loadState();
      const companyId = sanitizeSessionCompanyId(
        typeof req.body?.companyId === 'string' && COMPANY_PRESETS.some((p) => p.id === req.body.companyId)
          ? req.body.companyId
          : state.watcher.companyId
      );
      const jid = decodeURIComponent(req.params.jid || '').trim();
      const found = getChatThreadWithMessages(jid, companyId);
      if (!found) {
        res.status(404).json({ error: 'Chat not found in synced history for this WhatsApp account.' });
        return;
      }

      const latestIncoming = [...found.messages].reverse().find((m) => !m.fromMe);
      const incomingText =
        latestIncoming?.text ||
        found.thread.lastMessageText ||
        'Customer started a conversation asking about our products and services.';

      const requestedLang = parseReplyLanguageParam(req.body?.language, state.watcher.replyLanguageMode ?? 'Auto');

      const drafted = await draftInboxReply({
        companyId,
        language: requestedLang,
        customerName: found.thread.name,
        incomingText,
        knowledge: getCompanyKnowledge(companyId),
        recentHistory: found.messages
          .filter((m) => m.id !== latestIncoming?.id)
          .slice(-11)
          .map((m) => ({ fromMe: m.fromMe, text: m.text })),
      });

      res.json(drafted);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to draft AI reply for this chat.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({ error: message });
    }
  });

  // Smart Qualification Follow-Up Draft (reveals casual inquiry vs serious requirement)
  app.post('/api/chats/:jid/follow-up-draft', async (req, res) => {
    try {
      const state = loadState();
      const companyId = sanitizeSessionCompanyId(
        typeof req.body?.companyId === 'string' && COMPANY_PRESETS.some((p) => p.id === req.body.companyId)
          ? req.body.companyId
          : state.watcher.companyId
      );
      const jid = decodeURIComponent(req.params.jid || '').trim();
      const found = getChatThreadWithMessages(jid, companyId);
      if (!found) {
        res.status(404).json({ error: 'Chat not found in synced history for this WhatsApp account.' });
        return;
      }

      const requestedLang = parseReplyLanguageParam(req.body?.language, state.watcher.replyLanguageMode ?? 'Auto');
      const drafted = await draftSmartFollowUp({
        companyId,
        language: requestedLang,
        customerName: found.thread.name,
        attemptNumber: 1,
        knowledge: getCompanyKnowledge(companyId),
        recentHistory: found.messages.slice(-6).map((m) => ({ fromMe: m.fromMe, text: m.text })),
      });

      res.json(drafted);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to draft smart follow-up.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({ error: message });
    }
  });

  // 1-Click Send Smart Qualification Follow-Up live to WhatsApp
  app.post('/api/chats/:jid/follow-up-send', async (req, res) => {
    try {
      const state = loadState();
      const companyId = sanitizeSessionCompanyId(
        typeof req.body?.companyId === 'string' && COMPANY_PRESETS.some((p) => p.id === req.body.companyId)
          ? req.body.companyId
          : state.watcher.companyId
      );
      const jid = decodeURIComponent(req.params.jid || '').trim();
      const found = getChatThreadWithMessages(jid, companyId);
      if (!found) {
        res.status(404).json({ error: 'Chat not found in synced history for this WhatsApp account.' });
        return;
      }

      const requestedLang = parseReplyLanguageParam(req.body?.language, state.watcher.replyLanguageMode ?? 'Auto');
      const drafted = await draftSmartFollowUp({
        companyId,
        language: requestedLang,
        customerName: found.thread.name,
        attemptNumber: 1,
        knowledge: getCompanyKnowledge(companyId),
        recentHistory: found.messages.slice(-6).map((m) => ({ fromMe: m.fromMe, text: m.text })),
      });

      await sendViaWhatsAppWeb({
        companyId,
        phone: found.thread.phone,
        jid,
        message: drafted.reply,
        autoReplied: true,
        followUpNudge: true,
        matchedRuleTitle: 'Smart Follow-Up',
      });

      state.watcher.followUpsSentCount = (state.watcher.followUpsSentCount || 0) + 1;
      state.watcher.lastCheckedAt = new Date().toISOString();
      saveState(state);

      appendAuditLog({
        event: 'auto_reply_sent',
        phone: found.thread.phone,
        mode: 'whatsapp_web',
        source: 'smart_followup',
        detail: `[${companyId}] Sent Smart Follow-Up to ${found.thread.name} (${found.thread.phone}) in ${drafted.detectedLanguage} via ${drafted.model}.`,
      });

      const updated = getChatThreadWithMessages(jid, companyId);
      res.json({
        sent: true,
        reply: drafted.reply,
        model: drafted.model,
        detectedLanguage: drafted.detectedLanguage,
        thread: updated?.thread ?? null,
        messages: updated?.messages ?? [],
        health: buildHealthSnapshot(companyId),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to send smart follow-up.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 400).json({ error: message });
    }
  });

  // 1-Click AI Auto-Reply: generates grounded reply from Auto-Reply Brain AND sends it live to WhatsApp immediately
  app.post('/api/chats/:jid/auto-reply', async (req, res) => {
    try {
      const state = loadState();
      const companyId = sanitizeSessionCompanyId(
        typeof req.body?.companyId === 'string' && COMPANY_PRESETS.some((p) => p.id === req.body.companyId)
          ? req.body.companyId
          : state.watcher.companyId
      );
      const jid = decodeURIComponent(req.params.jid || '').trim();
      const found = getChatThreadWithMessages(jid, companyId);
      if (!found) {
        res.status(404).json({ error: 'Chat not found in synced history for this WhatsApp account.' });
        return;
      }

      const latestIncoming = [...found.messages].reverse().find((m) => !m.fromMe);
      const incomingText =
        latestIncoming?.text ||
        found.thread.lastMessageText ||
        'Customer asked for details about our products and services.';

      const requestedLang = parseReplyLanguageParam(req.body?.language, state.watcher.replyLanguageMode ?? 'Auto');

      const drafted = await draftInboxReply({
        companyId,
        language: requestedLang,
        customerName: found.thread.name,
        incomingText,
        knowledge: getCompanyKnowledge(companyId),
        recentHistory: found.messages
          .filter((m) => m.id !== latestIncoming?.id)
          .slice(-11)
          .map((m) => ({ fromMe: m.fromMe, text: m.text })),
      });

      await sendViaWhatsAppWeb({
        companyId,
        phone: found.thread.phone,
        jid,
        message: drafted.reply,
        autoReplied: true,
        matchedRuleTitle: drafted.matchedRuleTitle,
      });

      markChatRead(jid, companyId);
      state.watcher.autoRepliedCount = (state.watcher.autoRepliedCount || 0) + 1;
      state.watcher.lastCheckedAt = new Date().toISOString();
      saveState(state);

      appendAuditLog({
        event: 'auto_reply_sent',
        phone: found.thread.phone,
        mode: 'whatsapp_web',
        source: 'live_chat',
        detail: `[${companyId}] 1-click AI Auto-Reply sent to ${found.thread.name} (${found.thread.phone}) in ${drafted.detectedLanguage} via ${drafted.model}${drafted.matchedRuleTitle ? ` [Rule: ${drafted.matchedRuleTitle}]` : ''}.`,
      });

      const updated = getChatThreadWithMessages(jid, companyId);
      res.json({
        sent: true,
        reply: drafted.reply,
        model: drafted.model,
        detectedLanguage: drafted.detectedLanguage,
        matchedRuleTitle: drafted.matchedRuleTitle,
        matchedCatalogItems: drafted.matchedCatalogItems,
        thread: updated?.thread ?? null,
        messages: updated?.messages ?? [],
        health: buildHealthSnapshot(companyId),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to auto-reply to this chat.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 400).json({ error: message });
    }
  });

  // Batch Auto-Reply for all real unread 1-on-1 WhatsApp DM chats where the customer spoke last
  app.post('/api/chats/auto-reply-unread', async (req, res) => {
    try {
      const state = loadState();
      const companyId = sanitizeSessionCompanyId(
        typeof req.body?.companyId === 'string' && COMPANY_PRESETS.some((p) => p.id === req.body.companyId)
          ? req.body.companyId
          : state.watcher.companyId
      );

      if (getWhatsAppWebSession(companyId).status !== 'connected') {
        res.status(400).json({ error: 'Connect WhatsApp (Scan QR) for this business first to auto-reply to its real chats.' });
        return;
      }

      const allDms = listSyncedChats('', false, companyId);
      const targets = allDms.filter((c) => c.unreadCount > 0 && !c.lastMessageFromMe).slice(0, 10);
      let repliedCount = 0;

      for (const chat of targets) {
        const found = getChatThreadWithMessages(chat.jid, companyId);
        if (!found) continue;
        const latestIncoming = [...found.messages].reverse().find((m) => !m.fromMe);
        if (!latestIncoming?.text) continue;

        const drafted = await draftInboxReply({
          companyId,
          language: state.watcher.replyLanguageMode ?? 'Auto',
          customerName: chat.name,
          incomingText: latestIncoming.text,
          knowledge: getCompanyKnowledge(companyId),
          recentHistory: found.messages
            .filter((m) => m.id !== latestIncoming.id)
            .slice(-11)
            .map((m) => ({ fromMe: m.fromMe, text: m.text })),
        });

        await sendViaWhatsAppWeb({
          companyId,
          phone: chat.phone,
          jid: chat.jid,
          message: drafted.reply,
          autoReplied: true,
          matchedRuleTitle: drafted.matchedRuleTitle,
        });

        markChatRead(chat.jid, companyId);
        repliedCount += 1;
        state.watcher.autoRepliedCount = (state.watcher.autoRepliedCount || 0) + 1;
        appendAuditLog({
          event: 'auto_reply_sent',
          phone: chat.phone,
          mode: 'whatsapp_web',
          source: 'inbox_watcher',
          detail: `[${companyId}] Auto-replied unread real chat ${chat.name} (${chat.phone}) in ${drafted.detectedLanguage} via ${drafted.model}.`,
        });

        if (repliedCount < targets.length) {
          await sleep(2500);
        }
      }

      state.watcher.lastCheckedAt = new Date().toISOString();
      saveState(state);

      res.json({
        repliedCount,
        totalCandidates: targets.length,
        health: buildHealthSnapshot(companyId),
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to auto-reply unread real chats.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({ error: message });
    }
  });

  // --- AI Auto-Reply Watcher (Inbox Assistant) ---
  app.get('/api/inbox', (_req, res) => {
    const state = loadState();
    res.json({
      watcher: state.watcher,
      messages: state.inbox,
    });
  });

  app.patch('/api/watcher', (req, res) => {
    const state = loadState();
    const {
      enabled,
      mode,
      companyId,
      pollIntervalSec,
      replyLanguageMode,
      followUpEnabled,
      followUpDelayMin,
      followUpMaxAttempts,
    } = req.body ?? {};
    if (typeof enabled === 'boolean') state.watcher.enabled = enabled;
    if (mode === 'draft_approval' || mode === 'auto_reply') state.watcher.mode = mode as ReplyWatcherMode;
    if (typeof companyId === 'string' && COMPANY_PRESETS.some((p) => p.id === companyId)) {
      state.watcher.companyId = companyId;
    }
    if (replyLanguageMode === 'Auto' || replyLanguageMode === 'Bengali' || replyLanguageMode === 'English' || replyLanguageMode === 'Hindi') {
      state.watcher.replyLanguageMode = replyLanguageMode;
    }
    if (typeof followUpEnabled === 'boolean') {
      state.watcher.followUpEnabled = followUpEnabled;
    }
    if (followUpDelayMin !== undefined) {
      state.watcher.followUpDelayMin = clampFollowUpDelayMin(Number(followUpDelayMin));
    }
    if (followUpMaxAttempts !== undefined) {
      state.watcher.followUpMaxAttempts = clampFollowUpMaxAttempts(Number(followUpMaxAttempts));
    }
    if (pollIntervalSec !== undefined) {
      state.watcher.pollIntervalSec = clampPollIntervalSec(Number(pollIntervalSec));
    }
    saveState(state);
    res.json({ watcher: state.watcher, health: buildHealthSnapshot(state.watcher.companyId) });
  });

  app.post('/api/inbox/simulate', async (req, res) => {
    try {
      const { phone, customerName, incomingText, companyId, language } = req.body ?? {};
      const text = String(incomingText || '').trim();
      if (!text) {
        res.status(400).json({ error: 'Incoming customer message text is required.' });
        return;
      }
      const validLang = parseReplyLanguageParam(language, 'Auto');

      const saved = await handleInboundCustomerMessage({
        phone: String(phone || '9830099112'),
        customerName: String(customerName || 'New WhatsApp Lead'),
        incomingText: text,
        companyId: typeof companyId === 'string' ? companyId : undefined,
        language: validLang,
        channel: 'simulation',
      });

      const state = loadState();
      res.status(201).json({ message: saved, messages: state.inbox, health: buildHealthSnapshot() });
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Could not add incoming message.' });
    }
  });

  app.post('/api/inbox/process-unread', async (_req, res) => {
    try {
      const state = loadState();
      const unreadItems = state.inbox.filter((m) => m.status === 'unread');
      let processed = 0;

      for (const item of unreadItems) {
        const targetCompanyId = item.companyId || state.watcher.companyId;
        const drafted = await draftInboxReply({
          companyId: targetCompanyId,
          language: item.language,
          customerName: item.customerName,
          incomingText: item.incomingText,
          knowledge: getCompanyKnowledge(targetCompanyId),
        });

        item.draftReply = drafted.reply;
        item.matchedRuleTitle = drafted.matchedRuleTitle;
        item.matchedCatalogItems = drafted.matchedCatalogItems;

        if (state.watcher.mode === 'auto_reply') {
          if (state.safety.sendingMode === 'meta_cloud_api' && isMetaCloudConfigured()) {
            await sendViaMetaCloudApi({ phone: item.phone, message: drafted.reply });
          } else {
            const sessionCompany = resolveDispatchSessionCompanyId(targetCompanyId, getAllWhatsAppWebSessions(), true);
            if (sessionCompany) {
              await sendViaWhatsAppWeb({ companyId: sessionCompany, phone: item.phone, message: drafted.reply });
            }
          }
          item.sentReply = drafted.reply;
          item.status = 'replied';
          item.unread = false;
          item.repliedAt = new Date().toISOString();
          item.repliedMode = 'auto_reply';
          state.watcher.autoRepliedCount = (state.watcher.autoRepliedCount || 0) + 1;
          appendAuditLog({
            event: 'auto_reply_sent',
            phone: item.phone,
            mode: state.safety.sendingMode,
            source: 'inbox_watcher',
            detail: `Auto-Reply sweep answered ${item.customerName} (${item.phone}) via ${drafted.model}.`,
          });
        } else {
          item.status = 'draft_ready';
          appendAuditLog({
            event: 'auto_reply_draft',
            phone: item.phone,
            source: 'inbox_watcher',
            detail: `Prepared Gemini draft for ${item.customerName} (${item.phone}).`,
          });
        }
        processed += 1;
      }

      state.watcher.lastCheckedAt = new Date().toISOString();
      saveState(state);
      res.json({ processed, messages: state.inbox, watcher: state.watcher, health: buildHealthSnapshot() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Auto-reply sweep failed.';
      res.status(message.includes('GEMINI_API_KEY') ? 503 : 500).json({ error: message });
    }
  });

  app.post('/api/inbox/:id/draft', async (req, res) => {
    try {
      const state = loadState();
      const target = state.inbox.find((m) => m.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Inbox conversation not found.' });
        return;
      }

      const companyId = typeof req.body?.companyId === 'string' ? req.body.companyId : target.companyId;
      const requestedLang = parseReplyLanguageParam(req.body?.language, 'Auto');

      const drafted = await draftInboxReply({
        companyId,
        language: requestedLang,
        customerName: target.customerName,
        incomingText: target.incomingText,
        knowledge: getCompanyKnowledge(companyId),
      });

      target.companyId = companyId;
      target.language = drafted.detectedLanguage;
      target.draftReply = drafted.reply;
      target.matchedRuleTitle = drafted.matchedRuleTitle;
      target.matchedCatalogItems = drafted.matchedCatalogItems;
      if (target.status === 'unread') target.status = 'draft_ready';
      saveState(state);

      appendAuditLog({
        event: 'auto_reply_draft',
        phone: target.phone,
        source: 'inbox_watcher',
        detail: `Drafted ${drafted.detectedLanguage} reply for ${target.customerName} (${target.phone}).`,
      });

      res.json({ message: target, model: drafted.model, health: buildHealthSnapshot() });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to draft reply.';
      const status = message.includes('GEMINI_API_KEY') ? 503 : 500;
      res.status(status).json({ error: message });
    }
  });

  app.post('/api/inbox/:id/send', async (req, res) => {
    try {
      const state = loadState();
      const target = state.inbox.find((m) => m.id === req.params.id);
      if (!target) {
        res.status(404).json({ error: 'Inbox conversation not found.' });
        return;
      }

      const replyText = String(req.body?.replyText ?? target.draftReply ?? '').trim();
      if (!replyText) {
        res.status(400).json({ error: 'Reply text cannot be empty.' });
        return;
      }

      const activeMode = state.safety.sendingMode;
      let deliveredReal = false;
      if (activeMode === 'meta_cloud_api' && isMetaCloudConfigured()) {
        await sendViaMetaCloudApi({ phone: target.phone, message: replyText });
        deliveredReal = true;
      } else {
        const sessionCompany = resolveDispatchSessionCompanyId(target.companyId, getAllWhatsAppWebSessions(), true);
        if (sessionCompany) {
          await sendViaWhatsAppWeb({ companyId: sessionCompany, phone: target.phone, message: replyText });
          deliveredReal = true;
        }
      }

      target.draftReply = replyText;
      target.sentReply = replyText;
      target.status = 'replied';
      target.unread = false;
      target.repliedAt = new Date().toISOString();
      target.repliedMode = state.watcher.mode;
      saveState(state);

      appendAuditLog({
        event: 'auto_reply_sent',
        phone: target.phone,
        mode: activeMode,
        source: 'inbox_watcher',
        detail: deliveredReal
          ? `Sent real WhatsApp reply to ${target.customerName} (${target.phone}).`
          : `Saved approved reply for ${target.customerName} (${target.phone}) — link WhatsApp QR for live delivery.`,
      });

      res.json({ message: target, deliveredReal, health: buildHealthSnapshot() });
    } catch (err) {
      res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to send reply.' });
    }
  });

  // --- JSONL Audit Logs ---
  app.get('/api/logs', (req, res) => {
    const dateParam = typeof req.query.date === 'string' ? req.query.date : undefined;
    const dates = listLogDates();
    const activeDate = dateParam && dates.includes(dateParam) ? dateParam : dates[0];
    const entries = readAuditLogs(activeDate, 200);
    res.json({
      activeDate,
      dates,
      fileName: `logs/whatsapp_${activeDate}.jsonl`,
      entries,
    });
  });

  // --- Frontend Vite Middleware (Dev) or Static Dist (Prod) ---
  if (!IS_PRODUCTION) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[WhatsApp Automation Studio] Live Server running on http://127.0.0.1:${PORT} (mode: ${IS_PRODUCTION ? 'production' : 'development'})`
    );
  });
}

void createApp();
