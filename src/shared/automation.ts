import type { MediaType, QueueJob, DryRunPreviewItem } from './types';

const ALLOWED_MEDIA_EXTENSIONS = new Set(['.jpg', '.jpeg', '.png', '.pdf', '.mp4']);
const SAFE_JOB_ID_REGEX = /^[a-zA-Z0-9_-]{4,64}$/;
const SAFE_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Normalize phone numbers with default +91 (India) country code.
 * Accepts 10-digit Indian mobiles, 0-prefixed 11-digit, 91-prefixed 12-digit,
 * or explicit international numbers with leading +.
 */
export function normalizePhone(raw: string, defaultCountryCode = '+91'): string {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    throw new Error('Phone number is required.');
  }

  const hasPlus = trimmed.startsWith('+');
  const digits = trimmed.replace(/\D/g, '');

  if (hasPlus) {
    if (digits.length < 10 || digits.length > 15) {
      throw new Error(`Invalid international phone number: "${raw}"`);
    }
    return `+${digits}`;
  }

  // Strip leading 0 for local Indian format like 09830012345
  const cleaned = digits.startsWith('0') && digits.length === 11 ? digits.slice(1) : digits;

  if (cleaned.length === 10) {
    const cc = defaultCountryCode.startsWith('+') ? defaultCountryCode : `+${defaultCountryCode}`;
    return `${cc}${cleaned}`;
  }

  if (cleaned.length === 12 && cleaned.startsWith('91')) {
    return `+${cleaned}`;
  }

  if (cleaned.length >= 11 && cleaned.length <= 15) {
    return `+${cleaned}`;
  }

  throw new Error(`Invalid phone number "${raw}". Enter a 10-digit Indian number or +country code.`);
}

export function detectMediaType(filePathOrName?: string): MediaType {
  if (!filePathOrName || !filePathOrName.trim()) return 'none';
  const clean = filePathOrName.trim().toLowerCase().split('?')[0];
  if (clean.endsWith('.jpg') || clean.endsWith('.jpeg') || clean.endsWith('.png')) return 'image';
  if (clean.endsWith('.pdf')) return 'pdf';
  if (clean.endsWith('.mp4')) return 'video';
  return 'none';
}

export function isAllowedMediaExtension(filename: string): boolean {
  const lower = filename.trim().toLowerCase();
  const dotIdx = lower.lastIndexOf('.');
  if (dotIdx === -1) return false;
  return ALLOWED_MEDIA_EXTENSIONS.has(lower.slice(dotIdx));
}

export function isValidJobId(id: string): boolean {
  return SAFE_JOB_ID_REGEX.test(id);
}

export function isValidLogDate(dateStr: string): boolean {
  return SAFE_DATE_REGEX.test(dateStr);
}

export function interpolateMessage(template: string, name?: string): string {
  const safeName = (name ?? '').trim() || 'there';
  return (template ?? '').replace(/\{name\}/gi, safeName).trim();
}

export function countWords(text: string): number {
  const trimmed = (text ?? '').trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).filter(Boolean).length;
}

export function countEmojis(text: string): number {
  if (!text) return 0;
  const matches = text.match(/\p{Extended_Pictographic}/gu);
  return matches ? matches.length : 0;
}

export function clampDelayBounds(minSec: number, maxSec: number): { minDelaySec: number; maxDelaySec: number } {
  const safeMin = Math.max(4, Math.min(60, Math.round(Number(minSec) || 6)));
  const safeMax = Math.max(safeMin, Math.min(120, Math.round(Number(maxSec) || 14)));
  return { minDelaySec: safeMin, maxDelaySec: safeMax };
}

export function pickRandomDelaySec(minSec: number, maxSec: number, rng: () => number = Math.random): number {
  const { minDelaySec, maxDelaySec } = clampDelayBounds(minSec, maxSec);
  const span = maxDelaySec - minDelaySec;
  return minDelaySec + Math.round(rng() * span);
}

export interface ParsedCsvRow {
  lineNumber: number;
  phone: string;
  name: string;
  message: string;
  mediaPath: string;
  mediaType: MediaType;
}

export interface CsvParseResult {
  rows: ParsedCsvRow[];
  errors: { lineNumber: number; reason: string }[];
}

/**
 * RFC-4180 compliant CSV line tokenizer supporting quoted commas & escaped quotes.
 */
export function parseCsvRecords(csvText: string): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  const input = (csvText ?? '').replace(/^\uFEFF/, '');
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    const next = input[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field.trim());
      field = '';
    } else if (ch === '\r' && next === '\n') {
      row.push(field.trim());
      records.push(row);
      row = [];
      field = '';
      i++;
    } else if (ch === '\n' || ch === '\r') {
      row.push(field.trim());
      records.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field.trim());
    records.push(row);
  }

  return records.filter((r) => r.some((cell) => cell.length > 0));
}

export function parseCampaignCsv(csvText: string, fallbackMessage = ''): CsvParseResult {
  const records = parseCsvRecords(csvText);
  if (records.length === 0) {
    return { rows: [], errors: [{ lineNumber: 1, reason: 'CSV content is empty.' }] };
  }

  const firstRowLower = records[0].map((c) => c.toLowerCase().trim());
  const hasHeader =
    firstRowLower.includes('phone') ||
    firstRowLower.includes('mobile') ||
    firstRowLower.includes('number');

  let phoneIdx = 0;
  let nameIdx = 1;
  let messageIdx = 2;
  let mediaIdx = 3;
  let startIndex = 0;

  if (hasHeader) {
    startIndex = 1;
    phoneIdx = firstRowLower.findIndex((h) => h === 'phone' || h === 'mobile' || h === 'number');
    nameIdx = firstRowLower.findIndex((h) => h === 'name' || h === 'client' || h === 'customer');
    messageIdx = firstRowLower.findIndex((h) => h === 'message' || h === 'text' || h === 'body');
    mediaIdx = firstRowLower.findIndex((h) => h === 'media' || h === 'attachment' || h === 'file');
    if (phoneIdx < 0) phoneIdx = 0;
  }

  const rows: ParsedCsvRow[] = [];
  const errors: { lineNumber: number; reason: string }[] = [];

  for (let i = startIndex; i < records.length; i++) {
    const lineNumber = i + 1;
    const cols = records[i];
    const rawPhone = cols[phoneIdx] ?? '';
    const name = nameIdx >= 0 ? (cols[nameIdx] ?? '').trim() : '';
    const rawMessage = (messageIdx >= 0 ? (cols[messageIdx] ?? '').trim() : '') || fallbackMessage.trim();
    const mediaPath = mediaIdx >= 0 ? (cols[mediaIdx] ?? '').trim() : '';

    try {
      const phone = normalizePhone(rawPhone);
      if (!rawMessage) {
        errors.push({ lineNumber, reason: `Missing message text for ${phone}.` });
        continue;
      }
      rows.push({
        lineNumber,
        phone,
        name: name || 'Valued Client',
        message: rawMessage,
        mediaPath,
        mediaType: detectMediaType(mediaPath),
      });
    } catch (err) {
      errors.push({
        lineNumber,
        reason: err instanceof Error ? err.message : 'Invalid row format.',
      });
    }
  }

  return { rows, errors };
}

export function buildDryRunPreview(
  pendingJobs: QueueJob[],
  options: {
    minDelaySec: number;
    maxDelaySec: number;
    remainingDailyQuota: number;
    rng?: () => number;
  }
): DryRunPreviewItem[] {
  let cumulative = 0;
  return pendingJobs.map((job, idx) => {
    const delay = idx === 0 ? 0 : pickRandomDelaySec(options.minDelaySec, options.maxDelaySec, options.rng);
    cumulative += delay;
    const rendered = interpolateMessage(job.message, job.name);
    return {
      jobId: job.id,
      phone: job.phone,
      name: job.name,
      renderedMessage: rendered,
      mediaPath: job.mediaPath,
      mediaType: job.mediaType,
      estimatedDelaySec: delay,
      cumulativeWaitSec: cumulative,
      wordCount: countWords(rendered),
      withinDailyLimit: idx < options.remainingDailyQuota,
    };
  });
}

export function formatLocalDateKey(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function clampPollIntervalSec(sec: number): number {
  const numeric = Math.round(Number(sec));
  if (!Number.isFinite(numeric)) return 10;
  return Math.max(5, Math.min(120, numeric));
}

export function buildInboundMessageKey(phoneOrSender: string, text: string): string {
  const sender = (phoneOrSender ?? '').trim().toLowerCase().replace(/\s+/g, '');
  const snippet = (text ?? '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 120);
  return `${sender}::${snippet}`;
}

export function shouldAutoReply(params: {
  watcherEnabled: boolean;
  mode: 'draft_approval' | 'auto_reply';
  incomingText: string;
  dedupKey: string;
  alreadyProcessedKeys: Set<string>;
}): boolean {
  if (!params.watcherEnabled || params.mode !== 'auto_reply') return false;
  if (!params.incomingText || params.incomingText.trim().length < 2) return false;
  if (params.alreadyProcessedKeys.has(params.dedupKey)) return false;
  return true;
}

