import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_LEGACY_COMPANY_ID,
  getSessionAuthRelativeDir,
  getSessionChatsFilename,
  resolveDispatchSessionCompanyId,
  sanitizeSessionCompanyId,
  summarizeConnectedSessions,
} from './sessionRouting';
import type { WhatsAppWebSessionInfo } from './types';

function makeSession(companyId: string, status: WhatsAppWebSessionInfo['status']): WhatsAppWebSessionInfo {
  return {
    companyId,
    status,
    profileDir: `./.chrome_profile/${getSessionAuthRelativeDir(companyId)}`,
    runtime: status === 'disconnected' ? 'disconnected' : 'baileys_live',
    note: '',
  };
}

test('preserves legacy auth and chat paths for biswaz-interior', () => {
  assert.equal(getSessionAuthRelativeDir(DEFAULT_LEGACY_COMPANY_ID), 'baileys_auth');
  assert.equal(getSessionAuthRelativeDir(undefined), 'baileys_auth');
  assert.equal(getSessionChatsFilename(DEFAULT_LEGACY_COMPANY_ID), 'whatsapp_chats.json');
});

test('isolates auth directories and chat files per business', () => {
  assert.equal(getSessionAuthRelativeDir('super-marble-karimpur'), 'baileys_sessions/super-marble-karimpur');
  assert.equal(getSessionChatsFilename('super-marble-karimpur'), 'whatsapp_chats_super-marble-karimpur.json');
  assert.equal(getSessionAuthRelativeDir('hs-fit-club'), 'baileys_sessions/hs-fit-club');
  assert.equal(getSessionChatsFilename('hs-fit-club'), 'whatsapp_chats_hs-fit-club.json');
});

test('sanitizes path traversal attempts safely', () => {
  assert.equal(sanitizeSessionCompanyId('../../etc/passwd'), 'etcpasswd');
  assert.equal(sanitizeSessionCompanyId('   '), DEFAULT_LEGACY_COMPANY_ID);
});

test('summarizes connected WhatsApp accounts across multiple brains', () => {
  const sessions: Record<string, WhatsAppWebSessionInfo> = {
    'biswaz-interior': makeSession('biswaz-interior', 'connected'),
    'super-marble-karimpur': makeSession('super-marble-karimpur', 'disconnected'),
    'hs-fit-club': makeSession('hs-fit-club', 'connected'),
  };
  const summary = summarizeConnectedSessions(sessions);
  assert.equal(summary.connectedCount, 2);
  assert.equal(summary.totalCount, 3);
  assert.deepEqual(summary.connectedCompanyIds, ['biswaz-interior', 'hs-fit-club']);
});

test('prefers matching company session for dispatch and falls back cleanly when allowed', () => {
  const sessions: Record<string, WhatsAppWebSessionInfo> = {
    'biswaz-interior': makeSession('biswaz-interior', 'connected'),
    'super-marble-karimpur': makeSession('super-marble-karimpur', 'disconnected'),
    'hs-fit-club': makeSession('hs-fit-club', 'connected'),
  };
  assert.equal(resolveDispatchSessionCompanyId('hs-fit-club', sessions), 'hs-fit-club');
  assert.equal(resolveDispatchSessionCompanyId('super-marble-karimpur', sessions, true), 'biswaz-interior');
  assert.equal(resolveDispatchSessionCompanyId('super-marble-karimpur', sessions, false), null);
});
