import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractDisplayPhoneFromJid,
  extractReadableWhatsAppContent,
  filterAndSortChats,
  isIgnoredWhatsAppJid,
  normalizeWhatsAppJid,
  resolveCanonicalJid,
  upsertChatMessage,
} from './chatStoreLogic';
import type { WhatsAppChatMessage, WhatsAppChatThread } from './types';

test('normalizeWhatsAppJid strips device suffix and detects ignored broadcast/newsletter JIDs', () => {
  assert.equal(normalizeWhatsAppJid('919830011223:12@s.whatsapp.net'), '919830011223@s.whatsapp.net');
  assert.equal(isIgnoredWhatsAppJid('status@broadcast'), true);
  assert.equal(isIgnoredWhatsAppJid('1203630001@newsletter'), true);
  assert.equal(isIgnoredWhatsAppJid('919830011223@s.whatsapp.net'), false);
});

test('resolveCanonicalJid maps @lid JIDs to phone JIDs using altJid or lidToPnMap', () => {
  const map = { '1122334455@lid': '919830144210@s.whatsapp.net' };
  assert.equal(
    resolveCanonicalJid('1122334455:2@lid', undefined, map),
    '919830144210@s.whatsapp.net'
  );
  assert.equal(
    resolveCanonicalJid('99887766@lid', '919007622319:1@s.whatsapp.net', {}),
    '919007622319@s.whatsapp.net'
  );
  assert.equal(extractDisplayPhoneFromJid('919007622319@s.whatsapp.net'), '+919007622319');
});

test('extractReadableWhatsAppContent handles text, ephemeral wrappers, photos, documents, and voice notes', () => {
  assert.deepEqual(extractReadableWhatsAppContent({ conversation: '  Hello dada  ' }), {
    text: 'Hello dada',
    mediaType: 'text',
    hasRawText: true,
  });

  assert.deepEqual(
    extractReadableWhatsAppContent({
      ephemeralMessage: {
        message: {
          imageMessage: { caption: 'Plot photo' },
        },
      },
    }),
    {
      text: '[Photo] Plot photo',
      mediaType: 'image',
      hasRawText: true,
    }
  );

  assert.deepEqual(
    extractReadableWhatsAppContent({
      documentMessage: { fileName: 'Plan.pdf' },
    }),
    {
      text: '[Document: Plan.pdf]',
      mediaType: 'document',
      hasRawText: false,
    }
  );

  assert.equal(extractReadableWhatsAppContent({ audioMessage: {} }).text, '[Voice / Audio Message]');
});

test('upsertChatMessage deduplicates by ID, sorts chronologically, and enforces cap', () => {
  const base: WhatsAppChatMessage[] = [
    { id: 'm2', chatJid: 'a@s.whatsapp.net', fromMe: false, senderName: 'A', text: 'Second', timestamp: 2000 },
    { id: 'm1', chatJid: 'a@s.whatsapp.net', fromMe: true, senderName: 'Me', text: 'First', timestamp: 1000 },
  ];
  const merged = upsertChatMessage(
    base,
    { id: 'm3', chatJid: 'a@s.whatsapp.net', fromMe: false, senderName: 'A', text: 'Third', timestamp: 3000 },
    2
  );
  assert.equal(merged.length, 2);
  assert.deepEqual(
    merged.map((m) => m.id),
    ['m2', 'm3']
  );

  const updated = upsertChatMessage(merged, {
    id: 'm3',
    chatJid: 'a@s.whatsapp.net',
    fromMe: false,
    senderName: 'A',
    text: 'Third Updated',
    timestamp: 3000,
  });
  assert.equal(updated.length, 2);
  assert.equal(updated[1].text, 'Third Updated');
});

test('filterAndSortChats excludes groups by default, sorts newest first, and matches search queries', () => {
  const threads: WhatsAppChatThread[] = [
    {
      jid: '911111111111@s.whatsapp.net',
      phone: '+911111111111',
      name: 'Older Client',
      isGroup: false,
      unreadCount: 0,
      lastMessageText: 'Thanks',
      lastMessageFromMe: true,
      lastMessageTimestamp: 1000,
      messageCount: 2,
    },
    {
      jid: '12036300@g.us',
      phone: 'Group Chat',
      name: 'Family Group',
      isGroup: true,
      unreadCount: 5,
      lastMessageText: 'Good morning',
      lastMessageFromMe: false,
      lastMessageTimestamp: 5000,
      messageCount: 10,
    },
    {
      jid: '919830144210@s.whatsapp.net',
      phone: '+919830144210',
      name: 'Subrata Da',
      isGroup: false,
      unreadCount: 1,
      lastMessageText: '3D plan rate koto?',
      lastMessageFromMe: false,
      lastMessageTimestamp: 3000,
      messageCount: 4,
    },
  ];

  const dmOnly = filterAndSortChats(threads, '', false);
  assert.deepEqual(
    dmOnly.map((t) => t.name),
    ['Subrata Da', 'Older Client']
  );

  const searched = filterAndSortChats(threads, '3d plan', false);
  assert.equal(searched.length, 1);
  assert.equal(searched[0].name, 'Subrata Da');
});
