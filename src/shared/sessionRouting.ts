import { COMPANY_PRESETS } from './presets';
import type { WhatsAppWebSessionInfo } from './types';

export const DEFAULT_LEGACY_COMPANY_ID = COMPANY_PRESETS[0].id; // 'biswaz-interior'

/**
 * Resolves any companyId input to a safe, known preset slug (or safe alphanumeric slug).
 * Prevents directory traversal when constructing auth/chat file paths.
 */
export function sanitizeSessionCompanyId(rawCompanyId?: string | null): string {
  const trimmed = (rawCompanyId ?? '').trim().toLowerCase();
  if (!trimmed) return DEFAULT_LEGACY_COMPANY_ID;

  const matchedPreset = COMPANY_PRESETS.find((p) => p.id === trimmed);
  if (matchedPreset) return matchedPreset.id;

  const safeSlug = trimmed.replace(/[^a-z0-9_-]/g, '');
  return safeSlug || DEFAULT_LEGACY_COMPANY_ID;
}

/**
 * Returns the relative auth subdirectory under `.chrome_profile/` for a company.
 * Preserves legacy `baileys_auth` for the primary company so an already-linked
 * WhatsApp number stays connected seamlessly after upgrade.
 */
export function getSessionAuthRelativeDir(rawCompanyId?: string | null): string {
  const companyId = sanitizeSessionCompanyId(rawCompanyId);
  if (companyId === DEFAULT_LEGACY_COMPANY_ID) {
    return 'baileys_auth';
  }
  return `baileys_sessions/${companyId}`;
}

/**
 * Returns the isolated JSON filename under `data/` for a company's synced chats.
 * Preserves legacy `whatsapp_chats.json` for the primary company so all synced
 * chats remain intact with zero data loss.
 */
export function getSessionChatsFilename(rawCompanyId?: string | null): string {
  const companyId = sanitizeSessionCompanyId(rawCompanyId);
  if (companyId === DEFAULT_LEGACY_COMPANY_ID) {
    return 'whatsapp_chats.json';
  }
  return `whatsapp_chats_${companyId}.json`;
}

export function summarizeConnectedSessions(
  sessions: Record<string, WhatsAppWebSessionInfo>
): {
  connectedCount: number;
  totalCount: number;
  connectedCompanyIds: string[];
} {
  const entries = Object.entries(sessions);
  const connectedCompanyIds = entries
    .filter(([, session]) => session.status === 'connected')
    .map(([id]) => id);
  return {
    connectedCount: connectedCompanyIds.length,
    totalCount: entries.length,
    connectedCompanyIds,
  };
}

/**
 * Picks the best WhatsApp session to deliver an outbound campaign job:
 * 1. The job's own company session if it is connected.
 * 2. Otherwise returns null if strict, or falls back to the first connected session.
 */
export function resolveDispatchSessionCompanyId(
  jobCompanyId: string | undefined,
  sessions: Record<string, WhatsAppWebSessionInfo>,
  allowFallbackToAnyConnected = true
): string | null {
  const preferred = sanitizeSessionCompanyId(jobCompanyId);
  if (sessions[preferred]?.status === 'connected') {
    return preferred;
  }
  if (!allowFallbackToAnyConnected) {
    return null;
  }
  const fallback = Object.entries(sessions).find(([, s]) => s.status === 'connected');
  return fallback ? fallback[0] : null;
}
