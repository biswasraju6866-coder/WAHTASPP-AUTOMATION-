import fs from 'node:fs';
import path from 'node:path';
import type { WhatsAppChatMessage, WhatsAppChatThread } from '../src/shared/types';
import {
  extractDisplayPhoneFromJid,
  filterAndSortChats,
  isGroupWhatsAppJid,
  isIgnoredWhatsAppJid,
  normalizeWhatsAppJid,
  resolveCanonicalJid,
  upsertChatMessage,
} from '../src/shared/chatStoreLogic';
import {
  DEFAULT_LEGACY_COMPANY_ID,
  getSessionChatsFilename,
  sanitizeSessionCompanyId,
} from '../src/shared/sessionRouting';
import { classifyLeadIntent } from '../src/shared/followUpLogic';
import { DATA_DIR, ensureDirectories } from './storage';

const MAX_CHATS = 150;
const MAX_MESSAGES_PER_CHAT = 60;

interface StoredChatRecord extends WhatsAppChatThread {
  messages: WhatsAppChatMessage[];
}

interface WhatsAppChatStoreFile {
  contacts: Record<string, string>;
  lidToPn: Record<string, string>;
  chats: Record<string, StoredChatRecord>;
  historySyncProgress: number;
  lastSyncedAt?: string;
}

const memoryStores = new Map<string, WhatsAppChatStoreFile>();
const saveTimers = new Map<string, ReturnType<typeof setTimeout>>();

function createEmptyStore(): WhatsAppChatStoreFile {
  return {
    contacts: {},
    lidToPn: {},
    chats: {},
    historySyncProgress: 0,
  };
}

function getChatsFilePath(companyId?: string): string {
  return path.resolve(DATA_DIR, getSessionChatsFilename(companyId));
}

function getStore(rawCompanyId?: string): WhatsAppChatStoreFile {
  const companyId = sanitizeSessionCompanyId(rawCompanyId);
  const existing = memoryStores.get(companyId);
  if (existing) return existing;

  ensureDirectories();
  const filePath = getChatsFilePath(companyId);
  if (!fs.existsSync(filePath)) {
    const empty = createEmptyStore();
    memoryStores.set(companyId, empty);
    return empty;
  }

  try {
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw) as Partial<WhatsAppChatStoreFile>;
    const loaded: WhatsAppChatStoreFile = {
      contacts: parsed.contacts && typeof parsed.contacts === 'object' ? parsed.contacts : {},
      lidToPn: parsed.lidToPn && typeof parsed.lidToPn === 'object' ? parsed.lidToPn : {},
      chats: parsed.chats && typeof parsed.chats === 'object' ? parsed.chats : {},
      historySyncProgress: typeof parsed.historySyncProgress === 'number' ? parsed.historySyncProgress : 0,
      lastSyncedAt: parsed.lastSyncedAt,
    };
    memoryStores.set(companyId, loaded);
    return loaded;
  } catch {
    const empty = createEmptyStore();
    memoryStores.set(companyId, empty);
    return empty;
  }
}

function persistNow(rawCompanyId?: string): void {
  const companyId = sanitizeSessionCompanyId(rawCompanyId);
  ensureDirectories();
  const store = getStore(companyId);
  const entries = Object.entries(store.chats);
  if (entries.length > MAX_CHATS) {
    entries.sort((a, b) => b[1].lastMessageTimestamp - a[1].lastMessageTimestamp);
    store.chats = Object.fromEntries(entries.slice(0, MAX_CHATS));
  }
  fs.writeFileSync(getChatsFilePath(companyId), JSON.stringify(store, null, 2), 'utf8');
}

function schedulePersist(rawCompanyId?: string): void {
  const companyId = sanitizeSessionCompanyId(rawCompanyId);
  if (saveTimers.has(companyId)) return;
  const timer = setTimeout(() => {
    saveTimers.delete(companyId);
    persistNow(companyId);
  }, 400);
  saveTimers.set(companyId, timer);
}

function resolveDisplayName(companyId: string, jid: string, fallbackName?: string): string {
  const store = getStore(companyId);
  const norm = normalizeWhatsAppJid(jid);
  const contactName = store.contacts[norm];
  if (contactName && contactName.trim()) return contactName.trim();
  if (fallbackName && fallbackName.trim()) return fallbackName.trim();
  return extractDisplayPhoneFromJid(norm);
}

export function registerLidMapping(
  lid: string,
  pn: string,
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): void {
  const slug = sanitizeSessionCompanyId(companyId);
  const normLid = normalizeWhatsAppJid(lid);
  const normPn = normalizeWhatsAppJid(pn);
  if (!normLid || !normPn) return;
  const store = getStore(slug);
  store.lidToPn[normLid] = normPn;

  if (store.chats[normLid] && normLid !== normPn) {
    const lidChat = store.chats[normLid];
    const target = store.chats[normPn];
    if (target) {
      for (const msg of lidChat.messages) {
        target.messages = upsertChatMessage(target.messages, { ...msg, chatJid: normPn }, MAX_MESSAGES_PER_CHAT);
      }
      target.messageCount = target.messages.length;
      if (lidChat.lastMessageTimestamp > target.lastMessageTimestamp) {
        target.lastMessageTimestamp = lidChat.lastMessageTimestamp;
        target.lastMessageText = lidChat.lastMessageText;
        target.lastMessageFromMe = lidChat.lastMessageFromMe;
      }
      target.unreadCount = Math.max(target.unreadCount, lidChat.unreadCount);
    } else {
      store.chats[normPn] = {
        ...lidChat,
        jid: normPn,
        phone: extractDisplayPhoneFromJid(normPn),
        name: resolveDisplayName(slug, normPn, lidChat.name),
        messages: lidChat.messages.map((m) => ({ ...m, chatJid: normPn })),
      };
    }
    delete store.chats[normLid];
  }
  schedulePersist(slug);
}

export function upsertContacts(
  contacts: { id?: string; lid?: string; phoneNumber?: string; name?: string | null; notify?: string | null; verifiedName?: string | null }[],
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): void {
  const slug = sanitizeSessionCompanyId(companyId);
  const store = getStore(slug);
  let changed = false;

  for (const c of contacts) {
    const displayName = (c.name || c.notify || c.verifiedName || '').trim();
    const rawId = c.id ? normalizeWhatsAppJid(c.id) : '';
    const rawLid = c.lid ? normalizeWhatsAppJid(c.lid) : '';
    const rawPn = c.phoneNumber ? normalizeWhatsAppJid(c.phoneNumber) : rawId.endsWith('@s.whatsapp.net') ? rawId : '';

    if (rawLid && rawPn) {
      store.lidToPn[rawLid] = rawPn;
      changed = true;
    }

    if (displayName) {
      for (const key of [rawId, rawPn, rawLid]) {
        if (key && !isIgnoredWhatsAppJid(key)) {
          store.contacts[key] = displayName;
          if (store.chats[key]) {
            store.chats[key].name = displayName;
          }
          changed = true;
        }
      }
    }
  }

  if (changed) schedulePersist(slug);
}

export function upsertChatMetadata(
  chats: { id?: string | null; name?: string | null; conversationTimestamp?: number | LongLike | null; unreadCount?: number | null }[],
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): void {
  const slug = sanitizeSessionCompanyId(companyId);
  const store = getStore(slug);
  let changed = false;

  for (const ch of chats) {
    if (!ch.id) continue;
    const canonicalJid = resolveCanonicalJid(ch.id, undefined, store.lidToPn);
    if (isIgnoredWhatsAppJid(canonicalJid)) continue;

    const ts = toMillis(ch.conversationTimestamp);
    const existing = store.chats[canonicalJid];
    const name = resolveDisplayName(slug, canonicalJid, ch.name || existing?.name);

    if (existing) {
      if (ch.name && ch.name.trim()) existing.name = ch.name.trim();
      else existing.name = name;
      if (typeof ch.unreadCount === 'number' && ch.unreadCount >= 0) {
        existing.unreadCount = ch.unreadCount;
      }
      if (ts > existing.lastMessageTimestamp) {
        existing.lastMessageTimestamp = ts;
      }
    } else {
      store.chats[canonicalJid] = {
        jid: canonicalJid,
        phone: extractDisplayPhoneFromJid(canonicalJid),
        name,
        isGroup: isGroupWhatsAppJid(canonicalJid),
        unreadCount: typeof ch.unreadCount === 'number' && ch.unreadCount > 0 ? ch.unreadCount : 0,
        lastMessageText: 'Tap to view or start chatting',
        lastMessageFromMe: false,
        lastMessageTimestamp: ts || Date.now(),
        messageCount: 0,
        messages: [],
      };
    }
    changed = true;
  }

  if (changed) {
    store.lastSyncedAt = new Date().toISOString();
    schedulePersist(slug);
  }
}

export function recordSyncedMessage(params: {
  companyId?: string;
  id: string;
  rawJid: string;
  altJid?: string;
  fromMe: boolean;
  pushName?: string;
  text: string;
  mediaType?: WhatsAppChatMessage['mediaType'];
  timestampMs: number;
  autoReplied?: boolean;
  followUpNudge?: boolean;
  matchedRuleTitle?: string;
  incrementUnread?: boolean;
}): WhatsAppChatThread | null {
  const slug = sanitizeSessionCompanyId(params.companyId);
  const store = getStore(slug);
  const canonicalJid = resolveCanonicalJid(params.rawJid, params.altJid, store.lidToPn);
  if (isIgnoredWhatsAppJid(canonicalJid) || !params.text.trim()) return null;

  const normRaw = normalizeWhatsAppJid(params.rawJid);
  if (normRaw.endsWith('@lid') && params.altJid && params.altJid.endsWith('@s.whatsapp.net')) {
    store.lidToPn[normRaw] = normalizeWhatsAppJid(params.altJid);
  }

  if (!params.fromMe && params.pushName && params.pushName.trim() && !store.contacts[canonicalJid]) {
    store.contacts[canonicalJid] = params.pushName.trim();
  }

  const displayName = resolveDisplayName(slug, canonicalJid, !params.fromMe ? params.pushName : undefined);
  const existing = store.chats[canonicalJid];
  const msgEntry: WhatsAppChatMessage = {
    id: params.id,
    chatJid: canonicalJid,
    fromMe: params.fromMe,
    senderName: params.fromMe ? 'You' : displayName,
    text: params.text.trim(),
    timestamp: params.timestampMs || Date.now(),
    mediaType: params.mediaType || 'text',
    ...(params.autoReplied ? { autoReplied: true } : {}),
    ...(params.followUpNudge ? { followUpNudge: true } : {}),
    ...(params.matchedRuleTitle ? { matchedRuleTitle: params.matchedRuleTitle } : {}),
  };

  if (existing) {
    const prevCount = existing.messages.length;
    existing.messages = upsertChatMessage(existing.messages, msgEntry, MAX_MESSAGES_PER_CHAT);
    existing.messageCount = existing.messages.length;
    existing.name = resolveDisplayName(slug, canonicalJid, existing.name);
    const latest = existing.messages[existing.messages.length - 1];
    if (latest) {
      existing.lastMessageText = latest.text;
      existing.lastMessageFromMe = latest.fromMe;
      existing.lastMessageTimestamp = Math.max(existing.lastMessageTimestamp, latest.timestamp);
    }
    if (params.incrementUnread && !params.fromMe && existing.messages.length > prevCount) {
      existing.unreadCount += 1;
    }
    if (params.fromMe) {
      existing.unreadCount = 0;
    }
  } else {
    store.chats[canonicalJid] = {
      jid: canonicalJid,
      phone: extractDisplayPhoneFromJid(canonicalJid),
      name: displayName,
      isGroup: isGroupWhatsAppJid(canonicalJid),
      unreadCount: params.incrementUnread && !params.fromMe ? 1 : 0,
      lastMessageText: msgEntry.text,
      lastMessageFromMe: msgEntry.fromMe,
      lastMessageTimestamp: msgEntry.timestamp,
      messageCount: 1,
      messages: [msgEntry],
    };
  }

  store.lastSyncedAt = new Date().toISOString();
  schedulePersist(slug);
  const { messages: _ignored, ...summary } = store.chats[canonicalJid];
  return summary;
}

export function setHistorySyncProgress(
  progress: number,
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): void {
  const slug = sanitizeSessionCompanyId(companyId);
  const store = getStore(slug);
  store.historySyncProgress = Math.max(0, Math.min(100, Math.round(progress)));
  store.lastSyncedAt = new Date().toISOString();
  schedulePersist(slug);
}

export function getSyncedChatsSummary(
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): { count: number; dmCount: number; historySyncProgress: number; lastSyncedAt?: string } {
  const store = getStore(companyId);
  const all = Object.values(store.chats);
  const dmCount = all.filter((c) => !c.isGroup).length;
  return {
    count: all.length,
    dmCount,
    historySyncProgress: store.historySyncProgress,
    lastSyncedAt: store.lastSyncedAt,
  };
}

export function listSyncedChats(
  searchQuery = '',
  includeGroups = false,
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): WhatsAppChatThread[] {
  const store = getStore(companyId);
  const threads: WhatsAppChatThread[] = Object.values(store.chats).map(({ messages, ...summary }) => ({
    ...summary,
    intentTag: classifyLeadIntent(messages),
  }));
  return filterAndSortChats(threads, searchQuery, includeGroups);
}

export function listAllThreadsWithMessages(
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): { thread: WhatsAppChatThread; messages: WhatsAppChatMessage[] }[] {
  const store = getStore(companyId);
  return Object.values(store.chats).map(({ messages, ...summary }) => ({
    thread: {
      ...summary,
      intentTag: classifyLeadIntent(messages),
    },
    messages,
  }));
}

export function getChatThreadWithMessages(
  jid: string,
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): { thread: WhatsAppChatThread; messages: WhatsAppChatMessage[] } | null {
  const store = getStore(companyId);
  const canonical = resolveCanonicalJid(jid, undefined, store.lidToPn);
  const record = store.chats[canonical] ?? store.chats[normalizeWhatsAppJid(jid)];
  if (!record) return null;
  const { messages, ...thread } = record;
  return {
    thread: {
      ...thread,
      intentTag: classifyLeadIntent(messages),
    },
    messages,
  };
}

export function markChatRead(
  jid: string,
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): void {
  const slug = sanitizeSessionCompanyId(companyId);
  const store = getStore(slug);
  const canonical = resolveCanonicalJid(jid, undefined, store.lidToPn);
  const record = store.chats[canonical];
  if (record && record.unreadCount > 0) {
    record.unreadCount = 0;
    schedulePersist(slug);
  }
}

export function resolvePhoneForJid(
  rawJid: string,
  altJid?: string,
  companyId: string = DEFAULT_LEGACY_COMPANY_ID
): { jid: string; phone: string } {
  const store = getStore(companyId);
  const canonical = resolveCanonicalJid(rawJid, altJid, store.lidToPn);
  return {
    jid: canonical,
    phone: extractDisplayPhoneFromJid(canonical),
  };
}

export function clearSyncedChats(companyId: string = DEFAULT_LEGACY_COMPANY_ID): void {
  const slug = sanitizeSessionCompanyId(companyId);
  memoryStores.set(slug, createEmptyStore());
  const existingTimer = saveTimers.get(slug);
  if (existingTimer) {
    clearTimeout(existingTimer);
    saveTimers.delete(slug);
  }
  try {
    const filePath = getChatsFilePath(slug);
    if (fs.existsSync(filePath)) {
      fs.rmSync(filePath, { force: true });
    }
  } catch {
    // Ignore cleanup errors
  }
}

type LongLike = { toNumber?: () => number; low?: number };

export function toMillis(raw: number | LongLike | null | undefined): number {
  if (!raw) return 0;
  let num = 0;
  if (typeof raw === 'number') {
    num = raw;
  } else if (typeof raw === 'object') {
    if (typeof raw.toNumber === 'function') num = raw.toNumber();
    else if (typeof raw.low === 'number') num = raw.low;
  }
  if (!Number.isFinite(num) || num <= 0) return 0;
  return num < 10_000_000_000 ? num * 1000 : num;
}
