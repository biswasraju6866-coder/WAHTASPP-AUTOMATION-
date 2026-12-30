import fs from 'node:fs';
import path from 'node:path';
import makeWASocket, {
  Browsers,
  DisconnectReason,
  fetchLatestBaileysVersion,
  fetchLatestWaWebVersion,
  makeCacheableSignalKeyStore,
  useMultiFileAuthState,
  type WASocket,
} from '@whiskeysockets/baileys';
import QRCode from 'qrcode';
import pino from 'pino';
import { COMPANY_PRESETS, getCompanyPresetById } from '../src/shared/presets';
import type { WhatsAppWebSessionInfo } from '../src/shared/types';
import { detectMediaType, normalizePhone } from '../src/shared/automation';
import {
  extractReadableWhatsAppContent,
  isGroupWhatsAppJid,
  isIgnoredWhatsAppJid,
} from '../src/shared/chatStoreLogic';
import {
  DEFAULT_LEGACY_COMPANY_ID,
  getSessionAuthRelativeDir,
  sanitizeSessionCompanyId,
} from '../src/shared/sessionRouting';
import { appendAuditLog } from './storage';
import {
  clearSyncedChats,
  getSyncedChatsSummary,
  recordSyncedMessage,
  registerLidMapping,
  resolvePhoneForJid,
  setHistorySyncProgress,
  toMillis,
  upsertChatMetadata,
  upsertContacts,
} from './whatsappChatStore';

export type { WhatsAppWebSessionInfo };

export interface RealIncomingWhatsAppMessage {
  companyId: string;
  phone: string;
  jid: string;
  pushName: string;
  text: string;
  messageId: string;
}

type IncomingHandler = (msg: RealIncomingWhatsAppMessage) => Promise<void> | void;

interface ManagedWhatsAppSession {
  companyId: string;
  authDir: string;
  state: WhatsAppWebSessionInfo;
  activeSocket: WASocket | null;
  connectingPromise: Promise<WhatsAppWebSessionInfo> | null;
  reconnectTimer: ReturnType<typeof setTimeout> | null;
  pendingCredsSave: Promise<void>;
  socketGeneration: number;
}

const AUTH_BASE_DIR = path.resolve(process.cwd(), process.env.CHROME_PROFILE_DIR || '.chrome_profile');
const logger = pino({ level: 'silent' });

const managedSessions = new Map<string, ManagedWhatsAppSession>();
let incomingHandler: IncomingHandler | null = null;
let cachedWaVersion: { version?: [number, number, number]; fetchedAt: number } | null = null;

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(timeoutMs / 1000)}s. Please check WhatsApp connection and retry.`));
    }, timeoutMs);
  });
  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function getOrCreateManagedSession(rawCompanyId?: string): ManagedWhatsAppSession {
  const companyId = sanitizeSessionCompanyId(rawCompanyId);
  const existing = managedSessions.get(companyId);
  if (existing) return existing;

  const relDir = getSessionAuthRelativeDir(companyId);
  const authDir = path.resolve(AUTH_BASE_DIR, relDir);
  const preset = getCompanyPresetById(companyId);

  const created: ManagedWhatsAppSession = {
    companyId,
    authDir,
    state: {
      companyId,
      status: 'disconnected',
      profileDir: `./.chrome_profile/${relDir}`,
      runtime: 'disconnected',
      note: `Click "Connect WhatsApp (Scan QR)" to link a dedicated WhatsApp number for ${preset.shortName}.`,
    },
    activeSocket: null,
    connectingPromise: null,
    reconnectTimer: null,
    pendingCredsSave: Promise.resolve(),
    socketGeneration: 0,
  };

  managedSessions.set(companyId, created);
  return created;
}

export function registerIncomingWhatsAppHandler(handler: IncomingHandler): void {
  incomingHandler = handler;
}

export function getWhatsAppWebSession(companyId: string = DEFAULT_LEGACY_COMPANY_ID): WhatsAppWebSessionInfo {
  const managed = getOrCreateManagedSession(companyId);
  const syncSummary = getSyncedChatsSummary(managed.companyId);
  return {
    ...managed.state,
    syncedChatsCount: syncSummary.dmCount,
    historySyncProgress: syncSummary.historySyncProgress,
  };
}

export function getAllWhatsAppWebSessions(): Record<string, WhatsAppWebSessionInfo> {
  const result: Record<string, WhatsAppWebSessionInfo> = {};
  for (const preset of COMPANY_PRESETS) {
    result[preset.id] = getWhatsAppWebSession(preset.id);
  }
  for (const companyId of managedSessions.keys()) {
    if (!result[companyId]) {
      result[companyId] = getWhatsAppWebSession(companyId);
    }
  }
  return result;
}

function jidToDisplayPhone(jid: string): string {
  const userPart = jid.split('@')[0]?.split(':')[0] ?? '';
  const digits = userPart.replace(/\D/g, '');
  if (!digits) return jid;
  return `+${digits}`;
}

export function hasSavedWhatsAppAuth(companyId: string = DEFAULT_LEGACY_COMPANY_ID): boolean {
  const managed = getOrCreateManagedSession(companyId);
  const credsPath = path.join(managed.authDir, 'creds.json');
  if (!fs.existsSync(credsPath)) return false;
  try {
    const parsed = JSON.parse(fs.readFileSync(credsPath, 'utf8')) as { registered?: boolean; me?: { id?: string } };
    return Boolean(parsed?.registered || parsed?.me?.id);
  } catch {
    return false;
  }
}

function clearAuthDirectory(managed: ManagedWhatsAppSession): void {
  try {
    fs.rmSync(managed.authDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors
  }
}

async function resolveLatestWaVersion(): Promise<[number, number, number] | undefined> {
  if (cachedWaVersion && Date.now() - cachedWaVersion.fetchedAt < 30 * 60 * 1000) {
    return cachedWaVersion.version;
  }
  try {
    const live = await withTimeout(fetchLatestWaWebVersion({}), 6000, 'WA version lookup');
    if (Array.isArray(live?.version) && live.version.length === 3) {
      cachedWaVersion = { version: live.version, fetchedAt: Date.now() };
      return live.version;
    }
  } catch {
    // Fallback to Baileys default version lookup
  }
  try {
    const fallback = await withTimeout(fetchLatestBaileysVersion(), 5000, 'Baileys version lookup');
    if (Array.isArray(fallback?.version) && fallback.version.length === 3) {
      cachedWaVersion = { version: fallback.version, fetchedAt: Date.now() };
      return fallback.version;
    }
  } catch {
    // Let Baileys use built-in version
  }
  return undefined;
}

async function startLiveWhatsAppSocket(
  managed: ManagedWhatsAppSession,
  options?: {
    waitForQrOrOpenMs?: number;
    resetUnregisteredAuth?: boolean;
  }
): Promise<WhatsAppWebSessionInfo> {
  const waitForQrOrOpenMs = options?.waitForQrOrOpenMs ?? 10000;
  const preset = getCompanyPresetById(managed.companyId);

  if (options?.resetUnregisteredAuth && !hasSavedWhatsAppAuth(managed.companyId)) {
    clearAuthDirectory(managed);
  }

  if (!fs.existsSync(managed.authDir)) {
    fs.mkdirSync(managed.authDir, { recursive: true });
  }

  if (managed.reconnectTimer) {
    clearTimeout(managed.reconnectTimer);
    managed.reconnectTimer = null;
  }

  await managed.pendingCredsSave.catch(() => undefined);

  const myGeneration = ++managed.socketGeneration;

  if (managed.activeSocket) {
    const oldSock = managed.activeSocket;
    managed.activeSocket = null;
    try {
      oldSock.end(undefined);
    } catch {
      // Ignore socket close error
    }
  }

  const { state, saveCreds } = await useMultiFileAuthState(managed.authDir);
  const version = await resolveLatestWaVersion();

  managed.state.runtime = 'baileys_live';
  managed.state.status = 'qr_pending';
  managed.state.qrDataUrl = undefined;
  managed.state.note = hasSavedWhatsAppAuth(managed.companyId)
    ? `Finalizing WhatsApp login & syncing chats for ${preset.shortName}...`
    : `Connecting to WhatsApp servers to generate live QR for ${preset.shortName}...`;

  const sock = makeWASocket({
    auth: {
      creds: state.creds,
      keys: makeCacheableSignalKeyStore(state.keys, logger),
    },
    ...(version ? { version } : {}),
    logger,
    browser: Browsers.macOS('Chrome'),
    syncFullHistory: true,
    markOnlineOnConnect: false,
    connectTimeoutMs: 60_000,
    defaultQueryTimeoutMs: 60_000,
    keepAliveIntervalMs: 25_000,
    retryRequestDelayMs: 500,
    generateHighQualityLinkPreview: false,
  });

  managed.activeSocket = sock;

  sock.ev.on('creds.update', () => {
    managed.pendingCredsSave = managed.pendingCredsSave
      .then(() => Promise.resolve(saveCreds()))
      .catch(() => undefined);
  });

  let resolveInitialSignal: (() => void) | null = null;
  const initialSignal = new Promise<void>((resolve) => {
    resolveInitialSignal = resolve;
    setTimeout(resolve, waitForQrOrOpenMs);
  });

  sock.ev.on('connection.update', async (update) => {
    if (myGeneration !== managed.socketGeneration) return;

    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      try {
        const dataUrl = await QRCode.toDataURL(qr, {
          width: 320,
          margin: 2,
          color: { dark: '#041d14', light: '#f4fbf7' },
        });
        managed.state.status = 'qr_pending';
        managed.state.runtime = 'baileys_live';
        managed.state.qrDataUrl = dataUrl;
        managed.state.note = `Live WhatsApp QR ready for ${preset.shortName}! Open WhatsApp on the phone you want to link → Linked Devices → Link a Device.`;
        resolveInitialSignal?.();
        resolveInitialSignal = null;
      } catch {
        managed.state.note = 'Failed to render QR code image. Click Refresh Live QR to retry.';
      }
    }

    if (connection === 'open') {
      const userId = sock.user?.id ?? '';
      managed.state.status = 'connected';
      managed.state.runtime = 'baileys_live';
      managed.state.qrDataUrl = undefined;
      managed.state.connectedPhone = userId ? jidToDisplayPhone(userId) : undefined;
      managed.state.connectedName = sock.user?.name || `${preset.shortName} WhatsApp`;
      managed.state.connectedAt = new Date().toISOString();
      managed.state.note = `Connected live for ${preset.shortName} (${managed.state.connectedPhone || 'active'}). Syncing chats & running ${preset.shortName} Auto-Reply Brain.`;

      appendAuditLog({
        event: 'session_change',
        mode: 'whatsapp_web',
        phone: managed.state.connectedPhone,
        detail: `[${preset.shortName}] Real WhatsApp Multi-Device session connected (${managed.state.connectedPhone || 'active'}).`,
      });

      resolveInitialSignal?.();
      resolveInitialSignal = null;
    }

    if (connection === 'close') {
      const boomErr = lastDisconnect?.error as { output?: { statusCode?: number }; message?: string } | undefined;
      const statusCode = boomErr?.output?.statusCode;
      const errReason = boomErr?.message || '';

      if (statusCode === DisconnectReason.loggedOut || statusCode === DisconnectReason.badSession) {
        managed.activeSocket = null;
        managed.state.status = 'disconnected';
        managed.state.runtime = 'disconnected';
        managed.state.qrDataUrl = undefined;
        managed.state.connectedPhone = undefined;
        managed.state.connectedName = undefined;
        managed.state.connectedAt = undefined;
        managed.state.note =
          statusCode === DisconnectReason.badSession
            ? `${preset.shortName} session needed reset (code 500). Click "Refresh Live QR" to scan again.`
            : `${preset.shortName} WhatsApp logged out (code 401). Click "Connect WhatsApp (Scan QR)" to link again.`;
        clearAuthDirectory(managed);
        clearSyncedChats(managed.companyId);
        appendAuditLog({
          event: 'session_change',
          mode: 'whatsapp_web',
          detail: `[${preset.shortName}] WhatsApp session closed with code ${statusCode} (${errReason || 'logged out'}); cleared auth.`,
        });
        resolveInitialSignal?.();
        resolveInitialSignal = null;
        return;
      }

      if (statusCode === DisconnectReason.connectionReplaced) {
        managed.activeSocket = null;
        managed.state.status = 'disconnected';
        managed.state.runtime = 'disconnected';
        managed.state.qrDataUrl = undefined;
        managed.state.note = `${preset.shortName} WhatsApp session was opened elsewhere (code 440). Click Connect to resume here.`;
        resolveInitialSignal?.();
        resolveInitialSignal = null;
        return;
      }

      if (statusCode === DisconnectReason.restartRequired) {
        managed.state.status = 'qr_pending';
        managed.state.qrDataUrl = undefined;
        managed.state.note = `Phone verified for ${preset.shortName}! Finalizing WhatsApp connection & syncing chats...`;
        await managed.pendingCredsSave.catch(() => undefined);
        if (myGeneration === managed.socketGeneration) {
          managed.reconnectTimer = setTimeout(() => {
            void startLiveWhatsAppSocket(managed, { waitForQrOrOpenMs: 12000, resetUnregisteredAuth: false });
          }, 500);
        }
        return;
      }

      if (statusCode === DisconnectReason.timedOut && !hasSavedWhatsAppAuth(managed.companyId)) {
        managed.activeSocket = null;
        managed.state.status = 'disconnected';
        managed.state.runtime = 'disconnected';
        managed.state.qrDataUrl = undefined;
        managed.state.note = `QR code expired for ${preset.shortName} (code 408). Click "Refresh Live QR" to generate a new one.`;
        clearAuthDirectory(managed);
        resolveInitialSignal?.();
        resolveInitialSignal = null;
        return;
      }

      if (myGeneration === managed.socketGeneration) {
        managed.state.status = 'qr_pending';
        managed.state.qrDataUrl = undefined;
        managed.state.note = `Reconnecting ${preset.shortName} to WhatsApp servers${statusCode ? ` (code ${statusCode})` : ''}...`;
        await managed.pendingCredsSave.catch(() => undefined);
        managed.reconnectTimer = setTimeout(() => {
          void startLiveWhatsAppSocket(managed, { waitForQrOrOpenMs: 10000, resetUnregisteredAuth: false });
        }, 1800);
      }
    }
  });

  // --- Full Real WhatsApp Chat History Sync (isolated per companyId) ---
  sock.ev.on('messaging-history.set', ({ chats, contacts, messages, lidPnMappings, progress }) => {
    try {
      if (Array.isArray(lidPnMappings)) {
        for (const mapping of lidPnMappings) {
          if (mapping?.lid && mapping?.pn) {
            registerLidMapping(mapping.lid, mapping.pn, managed.companyId);
          }
        }
      }

      if (Array.isArray(contacts) && contacts.length > 0) {
        upsertContacts(contacts, managed.companyId);
      }

      if (Array.isArray(chats) && chats.length > 0) {
        upsertChatMetadata(chats, managed.companyId);
      }

      if (Array.isArray(messages) && messages.length > 0) {
        for (const msg of messages) {
          const rawJid = msg.key?.remoteJid ?? '';
          if (!rawJid || isIgnoredWhatsAppJid(rawJid)) continue;
          const altJid = (msg.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt;
          const extracted = extractReadableWhatsAppContent(msg.message as Record<string, unknown> | undefined);
          if (!extracted.text) continue;

          recordSyncedMessage({
            companyId: managed.companyId,
            id: msg.key?.id || `hist_${Date.now()}_${Math.random().toString(16).slice(2, 6)}`,
            rawJid,
            altJid,
            fromMe: Boolean(msg.key?.fromMe),
            pushName: msg.pushName ?? undefined,
            text: extracted.text,
            mediaType: extracted.mediaType,
            timestampMs: toMillis(msg.messageTimestamp) || Date.now(),
            incrementUnread: false,
          });
        }
      }

      if (typeof progress === 'number') {
        setHistorySyncProgress(progress, managed.companyId);
      } else {
        setHistorySyncProgress(100, managed.companyId);
      }
    } catch {
      // Keep sync listener resilient
    }
  });

  sock.ev.on('messaging-history.status', ({ status }) => {
    if (status === 'complete') {
      setHistorySyncProgress(100, managed.companyId);
    }
  });

  sock.ev.on('lid-mapping.update', (mapping) => {
    if (mapping?.lid && mapping?.pn) {
      registerLidMapping(mapping.lid, mapping.pn, managed.companyId);
    }
  });

  sock.ev.on('contacts.upsert', (contacts) => {
    if (Array.isArray(contacts)) upsertContacts(contacts, managed.companyId);
  });

  sock.ev.on('contacts.update', (contacts) => {
    if (Array.isArray(contacts)) upsertContacts(contacts, managed.companyId);
  });

  sock.ev.on('chats.upsert', (chats) => {
    if (Array.isArray(chats)) upsertChatMetadata(chats, managed.companyId);
  });

  sock.ev.on('chats.update', (chats) => {
    if (Array.isArray(chats)) upsertChatMetadata(chats, managed.companyId);
  });

  // --- Live Incoming & Outgoing WhatsApp Messages (automatically tagged with managed.companyId) ---
  sock.ev.on('messages.upsert', async (event) => {
    for (const msg of event.messages) {
      const rawJid = msg.key?.remoteJid ?? '';
      if (!rawJid || isIgnoredWhatsAppJid(rawJid)) continue;

      const altJid = (msg.key as { remoteJidAlt?: string } | undefined)?.remoteJidAlt;
      const extracted = extractReadableWhatsAppContent(msg.message as Record<string, unknown> | undefined);
      if (!extracted.text) continue;

      const fromMe = Boolean(msg.key?.fromMe);
      const messageId = msg.key?.id || `wa_${Date.now()}`;
      const timestampMs = toMillis(msg.messageTimestamp) || Date.now();

      recordSyncedMessage({
        companyId: managed.companyId,
        id: messageId,
        rawJid,
        altJid,
        fromMe,
        pushName: msg.pushName ?? undefined,
        text: extracted.text,
        mediaType: extracted.mediaType,
        timestampMs,
        incrementUnread: event.type === 'notify' && !fromMe,
      });

      if (event.type !== 'notify' || !incomingHandler || fromMe) continue;
      if (isGroupWhatsAppJid(rawJid)) continue;
      if (!extracted.hasRawText) continue;

      const resolved = resolvePhoneForJid(rawJid, altJid, managed.companyId);
      const pushName = (msg.pushName ?? '').trim() || resolved.phone;

      try {
        await incomingHandler({
          companyId: managed.companyId,
          phone: resolved.phone,
          jid: resolved.jid,
          pushName,
          text: extracted.text,
          messageId,
        });
      } catch (err) {
        appendAuditLog({
          event: 'failed',
          phone: resolved.phone,
          mode: 'whatsapp_web',
          source: 'inbox_watcher',
          detail: `[${preset.shortName}] Live incoming auto-reply error for ${pushName} (${resolved.jid}): ${err instanceof Error ? err.message : 'Unknown error'}`,
        });
      }
    }
  });

  await initialSignal;
  return getWhatsAppWebSession(managed.companyId);
}

export async function connectWhatsAppWeb(
  companyId: string = DEFAULT_LEGACY_COMPANY_ID,
  forceRefresh = false
): Promise<WhatsAppWebSessionInfo> {
  const managed = getOrCreateManagedSession(companyId);

  if (!forceRefresh && managed.activeSocket) {
    if (managed.state.status === 'connected') {
      return getWhatsAppWebSession(managed.companyId);
    }
    if (managed.state.status === 'qr_pending' && managed.state.qrDataUrl) {
      return getWhatsAppWebSession(managed.companyId);
    }
  }

  if (forceRefresh && !hasSavedWhatsAppAuth(managed.companyId)) {
    clearAuthDirectory(managed);
  }

  if (!managed.connectingPromise || forceRefresh) {
    managed.connectingPromise = startLiveWhatsAppSocket(managed, {
      waitForQrOrOpenMs: 10000,
      resetUnregisteredAuth: forceRefresh,
    }).finally(() => {
      managed.connectingPromise = null;
    });
  }
  return managed.connectingPromise;
}

export async function requestWhatsAppPairingCode(
  rawPhone: string,
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): Promise<{ pairingCode: string; phone: string; companyId: string }> {
  const managed = getOrCreateManagedSession(companyId);
  const preset = getCompanyPresetById(managed.companyId);
  const normalized = normalizePhone(rawPhone);
  const digits = normalized.replace(/\D/g, '');

  if (managed.state.status === 'connected' && managed.activeSocket) {
    throw new Error(`${preset.shortName} WhatsApp is already connected.`);
  }

  if (!managed.activeSocket || managed.state.status === 'disconnected') {
    await startLiveWhatsAppSocket(managed, { waitForQrOrOpenMs: 10000, resetUnregisteredAuth: true });
  }

  if (!managed.activeSocket) {
    throw new Error('WhatsApp socket is not ready yet. Please click Refresh Live QR and try again.');
  }

  const rawCode = await withTimeout(managed.activeSocket.requestPairingCode(digits), 15_000, 'Pairing code');
  const formatted = rawCode.length === 8 ? `${rawCode.slice(0, 4)}-${rawCode.slice(4)}` : rawCode;
  managed.state.note = `Enter pairing code ${formatted} inside WhatsApp on ${normalized} → Linked Devices → Link with phone number (${preset.shortName}).`;

  appendAuditLog({
    event: 'session_change',
    mode: 'whatsapp_web',
    phone: normalized,
    detail: `[${preset.shortName}] Generated 8-digit WhatsApp pairing code for ${normalized}.`,
  });

  return { pairingCode: formatted, phone: normalized, companyId: managed.companyId };
}

export async function autoReconnectIfAuthExists(): Promise<void> {
  const companyIds = COMPANY_PRESETS.map((p) => p.id);
  await Promise.all(
    companyIds.map(async (companyId) => {
      if (!hasSavedWhatsAppAuth(companyId)) return;
      const managed = getOrCreateManagedSession(companyId);
      try {
        await startLiveWhatsAppSocket(managed, { waitForQrOrOpenMs: 5000, resetUnregisteredAuth: false });
      } catch {
        // Non-fatal on startup
      }
    })
  );
}

export async function disconnectWhatsAppWeb(
  companyId: string = DEFAULT_LEGACY_COMPANY_ID,
  clearAuth = true
): Promise<WhatsAppWebSessionInfo> {
  const managed = getOrCreateManagedSession(companyId);
  const preset = getCompanyPresetById(managed.companyId);
  managed.socketGeneration += 1;

  if (managed.reconnectTimer) {
    clearTimeout(managed.reconnectTimer);
    managed.reconnectTimer = null;
  }

  if (managed.activeSocket) {
    const sock = managed.activeSocket;
    managed.activeSocket = null;
    try {
      if (clearAuth && managed.state.status === 'connected') {
        await withTimeout(sock.logout(), 5000, 'WhatsApp logout');
      } else {
        sock.end(undefined);
      }
    } catch {
      try {
        sock.end(undefined);
      } catch {
        // Ignore
      }
    }
  }

  if (clearAuth) {
    clearAuthDirectory(managed);
    clearSyncedChats(managed.companyId);
  }

  managed.state.status = 'disconnected';
  managed.state.runtime = 'disconnected';
  managed.state.qrDataUrl = undefined;
  managed.state.connectedPhone = undefined;
  managed.state.connectedName = undefined;
  managed.state.connectedAt = undefined;
  managed.state.note = `Disconnected ${preset.shortName}. Click "Connect WhatsApp (Scan QR)" to link again.`;

  appendAuditLog({
    event: 'session_change',
    mode: 'whatsapp_web',
    detail: `[${preset.shortName}] WhatsApp Web session disconnected by operator.`,
  });

  return getWhatsAppWebSession(managed.companyId);
}

export async function sendViaWhatsAppWeb(params: {
  companyId?: string;
  phone: string;
  jid?: string;
  message: string;
  mediaPath?: string;
  autoReplied?: boolean;
  followUpNudge?: boolean;
  matchedRuleTitle?: string;
}): Promise<{ delivered: boolean; runtime: 'baileys_live'; messageId?: string; companyId: string }> {
  const managed = getOrCreateManagedSession(params.companyId);
  const preset = getCompanyPresetById(managed.companyId);

  if (managed.state.status !== 'connected' || !managed.activeSocket) {
    throw new Error(
      `WhatsApp for ${preset.shortName} is not linked yet. Open WhatsApp Accounts and scan the live QR code for ${preset.shortName}.`
    );
  }

  const sock = managed.activeSocket;
  const digits = params.phone.replace(/\D/g, '');
  const targetJid = params.jid && params.jid.includes('@') ? params.jid : `${digits}@s.whatsapp.net`;

  try {
    await withTimeout(sock.sendPresenceUpdate('composing', targetJid), 2_000, 'Presence update');
    await new Promise((r) => setTimeout(r, 450));
  } catch {
    // Presence is optional; never block delivery
  }

  const mediaPath = params.mediaPath?.trim();
  const mediaType = detectMediaType(mediaPath);
  let sentResult;

  if (mediaPath && fs.existsSync(mediaPath) && mediaType !== 'none') {
    const fileBuf = fs.readFileSync(mediaPath);
    const fileName = path.basename(mediaPath);
    if (mediaType === 'image') {
      sentResult = await withTimeout(
        sock.sendMessage(targetJid, { image: fileBuf, caption: params.message }),
        15_000,
        'WhatsApp image send'
      );
    } else if (mediaType === 'pdf') {
      sentResult = await withTimeout(
        sock.sendMessage(targetJid, {
          document: fileBuf,
          mimetype: 'application/pdf',
          fileName,
          caption: params.message,
        }),
        15_000,
        'WhatsApp document send'
      );
    } else if (mediaType === 'video') {
      sentResult = await withTimeout(
        sock.sendMessage(targetJid, { video: fileBuf, caption: params.message }),
        20_000,
        'WhatsApp video send'
      );
    }
  } else {
    sentResult = await withTimeout(
      sock.sendMessage(targetJid, { text: params.message }),
      15_000,
      'WhatsApp message send'
    );
  }

  try {
    await withTimeout(sock.sendPresenceUpdate('paused', targetJid), 1_500, 'Presence clear');
  } catch {
    // Ignore
  }

  const messageId = sentResult?.key?.id ?? `out_${Date.now()}`;
  recordSyncedMessage({
    companyId: managed.companyId,
    id: messageId,
    rawJid: targetJid,
    fromMe: true,
    text: params.message,
    mediaType: mediaType === 'pdf' ? 'document' : mediaType === 'none' ? 'text' : mediaType,
    timestampMs: Date.now(),
    autoReplied: params.autoReplied,
    followUpNudge: params.followUpNudge,
    matchedRuleTitle: params.matchedRuleTitle,
    incrementUnread: false,
  });

  return {
    delivered: true,
    runtime: 'baileys_live',
    messageId,
    companyId: managed.companyId,
  };
}
