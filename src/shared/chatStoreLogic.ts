import type { WhatsAppChatMessage, WhatsAppChatThread } from './types';

/**
 * Normalizes a Baileys JID by stripping device suffixes (e.g. "919830011223:4@s.whatsapp.net" -> "919830011223@s.whatsapp.net").
 */
export function normalizeWhatsAppJid(jid: string): string {
  const trimmed = (jid || '').trim();
  if (!trimmed || !trimmed.includes('@')) return trimmed;
  const [userPart, domain] = trimmed.split('@');
  const baseUser = userPart.split(':')[0] ?? userPart;
  return `${baseUser}@${domain}`;
}

export function isIgnoredWhatsAppJid(jid: string): boolean {
  const norm = normalizeWhatsAppJid(jid);
  if (!norm) return true;
  if (norm === 'status@broadcast') return true;
  if (norm.endsWith('@broadcast')) return true;
  if (norm.endsWith('@newsletter')) return true;
  return false;
}

export function isGroupWhatsAppJid(jid: string): boolean {
  return normalizeWhatsAppJid(jid).endsWith('@g.us');
}

export function extractDisplayPhoneFromJid(jid: string): string {
  const norm = normalizeWhatsAppJid(jid);
  if (!norm) return '';
  if (norm.endsWith('@g.us')) return 'Group Chat';
  const userPart = norm.split('@')[0] ?? '';
  const digits = userPart.replace(/\D/g, '');
  if (!digits) return norm;
  if (norm.endsWith('@lid')) {
    return `WA ID ${digits.slice(-8)}`;
  }
  return `+${digits}`;
}

/**
 * Resolves a preferred canonical JID & phone when WhatsApp sends a @lid JID alongside an alternate phone JID or LID->PN mapping.
 */
export function resolveCanonicalJid(
  rawJid: string,
  altJid: string | undefined,
  lidToPnMap: Record<string, string>
): string {
  const norm = normalizeWhatsAppJid(rawJid);
  if (altJid && altJid.endsWith('@s.whatsapp.net')) {
    return normalizeWhatsAppJid(altJid);
  }
  if (norm.endsWith('@lid') && lidToPnMap[norm]) {
    return normalizeWhatsAppJid(lidToPnMap[norm]);
  }
  return norm;
}

/**
 * Extracts readable text and media category from any Baileys WAMessage.message payload.
 */
export function extractReadableWhatsAppContent(
  message: Record<string, unknown> | null | undefined
): { text: string; mediaType: NonNullable<WhatsAppChatMessage['mediaType']>; hasRawText: boolean } {
  if (!message) return { text: '', mediaType: 'text', hasRawText: false };

  // Unwrap ephemeral / viewOnce wrappers if present
  const ephemeral = message.ephemeralMessage as { message?: Record<string, unknown> } | undefined;
  if (ephemeral?.message) {
    return extractReadableWhatsAppContent(ephemeral.message);
  }
  const viewOnce =
    (message.viewOnceMessage as { message?: Record<string, unknown> } | undefined) ??
    (message.viewOnceMessageV2 as { message?: Record<string, unknown> } | undefined);
  if (viewOnce?.message) {
    return extractReadableWhatsAppContent(viewOnce.message);
  }

  if (typeof message.conversation === 'string' && message.conversation.trim()) {
    return { text: message.conversation.trim(), mediaType: 'text', hasRawText: true };
  }

  const ext = message.extendedTextMessage as { text?: string } | undefined;
  if (typeof ext?.text === 'string' && ext.text.trim()) {
    return { text: ext.text.trim(), mediaType: 'text', hasRawText: true };
  }

  const img = message.imageMessage as { caption?: string } | undefined;
  if (img) {
    const caption = img.caption?.trim();
    return {
      text: caption ? `[Photo] ${caption}` : '[Photo]',
      mediaType: 'image',
      hasRawText: Boolean(caption),
    };
  }

  const vid = message.videoMessage as { caption?: string } | undefined;
  if (vid) {
    const caption = vid.caption?.trim();
    return {
      text: caption ? `[Video] ${caption}` : '[Video]',
      mediaType: 'video',
      hasRawText: Boolean(caption),
    };
  }

  const doc = message.documentMessage as { caption?: string; fileName?: string } | undefined;
  if (doc) {
    const caption = doc.caption?.trim();
    const label = doc.fileName ? `[Document: ${doc.fileName}]` : '[Document]';
    return {
      text: caption ? `${label} ${caption}` : label,
      mediaType: 'document',
      hasRawText: Boolean(caption),
    };
  }

  if (message.audioMessage) {
    return { text: '[Voice / Audio Message]', mediaType: 'audio', hasRawText: false };
  }

  if (message.stickerMessage) {
    return { text: '[Sticker]', mediaType: 'sticker', hasRawText: false };
  }

  if (message.locationMessage || message.liveLocationMessage) {
    return { text: '[Shared Location]', mediaType: 'location', hasRawText: false };
  }

  return { text: '', mediaType: 'text', hasRawText: false };
}

/**
 * Merges a message into a chronologically sorted, deduplicated message list capped to maxMessages.
 */
export function upsertChatMessage(
  existing: WhatsAppChatMessage[],
  incoming: WhatsAppChatMessage,
  maxMessages = 60
): WhatsAppChatMessage[] {
  const index = existing.findIndex((m) => m.id === incoming.id);
  const next = index >= 0 ? existing.map((m, i) => (i === index ? { ...m, ...incoming } : m)) : [...existing, incoming];
  next.sort((a, b) => a.timestamp - b.timestamp);
  if (next.length > maxMessages) {
    return next.slice(next.length - maxMessages);
  }
  return next;
}

/**
 * Filters and sorts chat threads with newest conversations first.
 */
export function filterAndSortChats(
  chats: WhatsAppChatThread[],
  searchQuery = '',
  includeGroups = false
): WhatsAppChatThread[] {
  const q = searchQuery.trim().toLowerCase();
  return chats
    .filter((chat) => {
      if (!includeGroups && chat.isGroup) return false;
      if (!q) return true;
      return (
        chat.name.toLowerCase().includes(q) ||
        chat.phone.toLowerCase().includes(q) ||
        chat.lastMessageText.toLowerCase().includes(q)
      );
    })
    .sort((a, b) => b.lastMessageTimestamp - a.lastMessageTimestamp);
}
