import test from 'node:test';
import assert from 'node:assert/strict';
import {
  clampFollowUpDelayMin,
  clampFollowUpMaxAttempts,
  classifyLeadIntent,
  evaluateFollowUpEligibility,
} from './followUpLogic';
import type { WhatsAppChatMessage } from './types';

function msg(partial: Partial<WhatsAppChatMessage> & { text: string; fromMe: boolean; timestamp: number }): WhatsAppChatMessage {
  return {
    id: `m_${Math.random().toString(16).slice(2)}`,
    chatJid: '919830011223@s.whatsapp.net',
    senderName: partial.fromMe ? 'You' : 'Customer',
    ...partial,
  };
}

test('clamps follow-up delay and max attempts to safe anti-ban ranges', () => {
  assert.equal(clampFollowUpDelayMin(0), 2);
  assert.equal(clampFollowUpDelayMin(15), 15);
  assert.equal(clampFollowUpDelayMin(9999), 1440);
  assert.equal(clampFollowUpMaxAttempts(0), 1);
  assert.equal(clampFollowUpMaxAttempts(5), 2);
});

test('triggers follow-up only after delay on silent bot-replied DM threads within 24h', () => {
  const now = 1_700_000_000_000;
  const messages: WhatsAppChatMessage[] = [
    msg({ fromMe: false, text: 'Dada interior design er rate koto?', timestamp: now - 25 * 60_000 }),
    msg({ fromMe: true, text: 'Namaskar! Amader package ₹15,000 theke start.', timestamp: now - 20 * 60_000, autoReplied: true }),
  ];

  // After 20 mins with 15 min delay -> eligible!
  const res = evaluateFollowUpEligibility({ isGroup: false, messages, delayMin: 15, maxAttempts: 1, nowMs: now });
  assert.equal(res.eligible, true);
  assert.equal(res.attemptNumber, 1);

  // With 30 min delay -> still waiting
  const waiting = evaluateFollowUpEligibility({ isGroup: false, messages, delayMin: 30, maxAttempts: 1, nowMs: now });
  assert.equal(waiting.eligible, false);
  assert.equal(waiting.reason, 'waiting_for_delay');

  // Group chat -> never eligible
  const grp = evaluateFollowUpEligibility({ isGroup: true, messages, delayMin: 15, maxAttempts: 1, nowMs: now });
  assert.equal(grp.eligible, false);
  assert.equal(grp.reason, 'group_chat');
});

test('never blasts manual personal chats or exceeds max follow-up attempts', () => {
  const now = 1_700_000_000_000;
  const personalChat: WhatsAppChatMessage[] = [
    msg({ fromMe: false, text: 'Kemon acho?', timestamp: now - 40 * 60_000 }),
    msg({ fromMe: true, text: 'Bhalo achi!', timestamp: now - 30 * 60_000 }), // not autoReplied
  ];
  assert.equal(
    evaluateFollowUpEligibility({ isGroup: false, messages: personalChat, delayMin: 15, maxAttempts: 1, nowMs: now }).reason,
    'not_bot_managed_reply'
  );

  const alreadyNudged: WhatsAppChatMessage[] = [
    msg({ fromMe: false, text: 'Price?', timestamp: now - 60 * 60_000 }),
    msg({ fromMe: true, text: 'Starts at ₹15k', timestamp: now - 55 * 60_000, autoReplied: true }),
    msg({ fromMe: true, text: 'Just checking if you are planning soon or exploring ideas?', timestamp: now - 25 * 60_000, followUpNudge: true }),
  ];
  assert.equal(
    evaluateFollowUpEligibility({ isGroup: false, messages: alreadyNudged, delayMin: 15, maxAttempts: 1, nowMs: now }).reason,
    'max_attempts_reached'
  );
  // With maxAttempts = 2 -> eligible for 2nd gentle follow-up
  assert.equal(
    evaluateFollowUpEligibility({ isGroup: false, messages: alreadyNudged, delayMin: 15, maxAttempts: 2, nowMs: now }).eligible,
    true
  );
});

test('classifies lead intent accurately between casual inquiry, serious requirement, and follow-up sent', () => {
  const now = 1_700_000_000_000;
  assert.equal(
    classifyLeadIntent([
      msg({ fromMe: false, text: 'Price?', timestamp: now - 5000 }),
    ]),
    'casual_inquiry'
  );
  assert.equal(
    classifyLeadIntent([
      msg({ fromMe: false, text: '1200 sq ft duplex house plan needed next week, can we schedule a Google Meet?', timestamp: now - 5000 }),
    ]),
    'serious_requirement'
  );
  assert.equal(
    classifyLeadIntent([
      msg({ fromMe: false, text: 'Rate koto?', timestamp: now - 60_000 }),
      msg({ fromMe: true, text: '₹15,000 theke start.', timestamp: now - 50_000, autoReplied: true }),
      msg({ fromMe: true, text: 'Apni ki ekhon sudhu idea nichhen naki plan ache?', timestamp: now - 10_000, followUpNudge: true }),
    ]),
    'followup_sent'
  );
});
