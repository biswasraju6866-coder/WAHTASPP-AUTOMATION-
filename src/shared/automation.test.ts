import test from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizePhone,
  detectMediaType,
  isAllowedMediaExtension,
  isValidJobId,
  isValidLogDate,
  interpolateMessage,
  countWords,
  countEmojis,
  clampDelayBounds,
  pickRandomDelaySec,
  parseCampaignCsv,
  buildDryRunPreview,
  clampPollIntervalSec,
  buildInboundMessageKey,
  shouldAutoReply,
} from './automation';
import type { QueueJob } from './types';

test('normalizePhone prepends +91 for 10-digit Indian numbers and handles formats', () => {
  assert.equal(normalizePhone('9830012345'), '+919830012345');
  assert.equal(normalizePhone('098300 12345'), '+919830012345');
  assert.equal(normalizePhone('91-98300-12345'), '+919830012345');
  assert.equal(normalizePhone('+91 98300 12345'), '+919830012345');
  assert.equal(normalizePhone('+971 50 123 4567'), '+971501234567');
  assert.throws(() => normalizePhone('12345'), /Invalid phone number/);
  assert.throws(() => normalizePhone(''), /Phone number is required/);
});

test('detectMediaType and extension allowlist validate jpg, png, pdf, mp4 only', () => {
  assert.equal(detectMediaType('plan.PDF'), 'pdf');
  assert.equal(detectMediaType('marble_slab.jpg'), 'image');
  assert.equal(detectMediaType('elevation.png'), 'image');
  assert.equal(detectMediaType('gym_reel.mp4'), 'video');
  assert.equal(detectMediaType('malware.exe'), 'none');
  assert.equal(isAllowedMediaExtension('brochure.pdf'), true);
  assert.equal(isAllowedMediaExtension('reel.mp4'), true);
  assert.equal(isAllowedMediaExtension('script.bat'), false);
});

test('safe job id and log date validators block path traversal attempts', () => {
  assert.equal(isValidJobId('job_1734123456_ab12'), true);
  assert.equal(isValidJobId('../etc/passwd'), false);
  assert.equal(isValidJobId('job/../../secret'), false);
  assert.equal(isValidLogDate('2026-12-14'), true);
  assert.equal(isValidLogDate('../2026-12-14'), false);
});

test('interpolateMessage replaces {name} and counts words & emojis accurately', () => {
  const rendered = interpolateMessage('Nomoshkar {name}, your 3D Home Plan is ready! 🏡✨', 'Subrata Da');
  assert.equal(rendered, 'Nomoshkar Subrata Da, your 3D Home Plan is ready! 🏡✨');
  assert.equal(countWords(rendered), 10);
  assert.equal(countEmojis(rendered), 2);
  assert.equal(interpolateMessage('Hello {name}', ''), 'Hello there');
});

test('anti-ban delay bounds and random delay stay within 6-14s safety range', () => {
  const bounds = clampDelayBounds(2, 10);
  assert.deepEqual(bounds, { minDelaySec: 4, maxDelaySec: 10 });
  assert.equal(pickRandomDelaySec(6, 14, () => 0), 6);
  assert.equal(pickRandomDelaySec(6, 14, () => 0.5), 10);
  assert.equal(pickRandomDelaySec(6, 14, () => 1), 14);
});

test('parseCampaignCsv parses headers, quoted commas, media paths, and reports invalid rows', () => {
  const csv = [
    'phone,name,message,media',
    '9830011223,"Arindam Sen","Nomoshkar {name}, fresh Italian marble arrived, visit today!",marble.jpg',
    '+91 90070 44556,Riya Das,"Hi {name}, your floor plan PDF is attached.",plan.pdf',
    '123,Broken Row,"Bad phone",',
  ].join('\n');

  const result = parseCampaignCsv(csv);
  assert.equal(result.rows.length, 2);
  assert.equal(result.errors.length, 1);
  assert.equal(result.rows[0].phone, '+919830011223');
  assert.equal(result.rows[0].name, 'Arindam Sen');
  assert.equal(result.rows[0].mediaType, 'image');
  assert.equal(result.rows[1].phone, '+919007044556');
  assert.equal(result.rows[1].mediaType, 'pdf');
});

test('buildDryRunPreview calculates cumulative waits and flags daily quota limits', () => {
  const jobs: QueueJob[] = [
    {
      id: 'job_0001',
      phone: '+919830011223',
      name: 'Arindam',
      message: 'Hello {name}!',
      renderedMessage: 'Hello Arindam!',
      mediaPath: '',
      mediaType: 'none',
      companyId: 'biswaz-interior',
      status: 'pending',
      source: 'studio',
      createdAt: '2026-12-14T10:00:00.000Z',
      updatedAt: '2026-12-14T10:00:00.000Z',
    },
    {
      id: 'job_0002',
      phone: '+919830011224',
      name: 'Priya',
      message: 'Namaste {name}, ready?',
      renderedMessage: 'Namaste Priya, ready?',
      mediaPath: 'plan.pdf',
      mediaType: 'pdf',
      companyId: 'biswaz-interior',
      status: 'pending',
      source: 'csv',
      createdAt: '2026-12-14T10:01:00.000Z',
      updatedAt: '2026-12-14T10:01:00.000Z',
    },
  ];

  const preview = buildDryRunPreview(jobs, {
    minDelaySec: 6,
    maxDelaySec: 14,
    remainingDailyQuota: 1,
    rng: () => 0.5,
  });

  assert.equal(preview.length, 2);
  assert.equal(preview[0].estimatedDelaySec, 0);
  assert.equal(preview[0].withinDailyLimit, true);
  assert.equal(preview[1].estimatedDelaySec, 10);
  assert.equal(preview[1].cumulativeWaitSec, 10);
  assert.equal(preview[1].withinDailyLimit, false);
});

test('auto-reply watcher clamps poll intervals and prevents duplicate replies', () => {
  assert.equal(clampPollIntervalSec(1), 5);
  assert.equal(clampPollIntervalSec(15), 15);
  assert.equal(clampPollIntervalSec(999), 120);

  const key = buildInboundMessageKey('+91 98300 11223', '  Dada 3D plan koto?  ');
  assert.equal(key, '+919830011223::dada 3d plan koto?');

  const seen = new Set<string>([key]);
  assert.equal(
    shouldAutoReply({
      watcherEnabled: true,
      mode: 'auto_reply',
      incomingText: 'Dada 3D plan koto?',
      dedupKey: key,
      alreadyProcessedKeys: seen,
    }),
    false
  );
  assert.equal(
    shouldAutoReply({
      watcherEnabled: true,
      mode: 'auto_reply',
      incomingText: 'New price inquiry',
      dedupKey: buildInboundMessageKey('+919830011223', 'New price inquiry'),
      alreadyProcessedKeys: seen,
    }),
    true
  );
  assert.equal(
    shouldAutoReply({
      watcherEnabled: true,
      mode: 'draft_approval',
      incomingText: 'New price inquiry',
      dedupKey: buildInboundMessageKey('+919830011223', 'New price inquiry'),
      alreadyProcessedKeys: new Set(),
    }),
    false
  );
  // Unique messageId allows a customer to say "Hello" again while blocking duplicate delivery of the same message
  assert.equal(
    shouldAutoReply({
      watcherEnabled: true,
      mode: 'auto_reply',
      incomingText: 'Hello',
      dedupKey: 'msg_id::WAMID_001',
      alreadyProcessedKeys: new Set(['msg_id::WAMID_001']),
    }),
    false
  );
  assert.equal(
    shouldAutoReply({
      watcherEnabled: true,
      mode: 'auto_reply',
      incomingText: 'Hello',
      dedupKey: 'msg_id::WAMID_002',
      alreadyProcessedKeys: new Set(['msg_id::WAMID_001']),
    }),
    true
  );
});

