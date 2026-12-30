import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type {
  AuditLogEntry,
  InboxMessage,
  QueueJob,
  ReplyLanguageOption,
  ReplyWatcherMode,
  SafetyConfig,
} from '../src/shared/types';
import {
  clampDelayBounds,
  detectMediaType,
  formatLocalDateKey,
  interpolateMessage,
  isAllowedMediaExtension,
  isValidJobId,
  isValidLogDate,
  normalizePhone,
} from '../src/shared/automation';
import { COMPANY_PRESETS } from '../src/shared/presets';

export const ROOT_DIR = process.cwd();
export const QUEUE_DIR = path.resolve(ROOT_DIR, 'queue');
export const SENT_DIR = path.resolve(ROOT_DIR, 'sent');
export const LOGS_DIR = path.resolve(ROOT_DIR, 'logs');
export const UPLOADS_DIR = path.resolve(ROOT_DIR, 'uploads');
export const DATA_DIR = path.resolve(ROOT_DIR, 'data');
const STATE_FILE = path.resolve(DATA_DIR, 'studio_state.json');

interface StudioState {
  safety: SafetyConfig;
  lastDryRunAt?: string;
  watcher: {
    enabled: boolean;
    mode: ReplyWatcherMode;
    companyId: string;
    replyLanguageMode: ReplyLanguageOption;
    followUpEnabled: boolean;
    followUpDelayMin: number;
    followUpMaxAttempts: number;
    followUpsSentCount: number;
    pollIntervalSec: number;
    lastCheckedAt?: string;
    autoRepliedCount: number;
  };
  processedMessageKeys: string[];
  inbox: InboxMessage[];
}

function assertInsideDir(targetPath: string, baseDir: string): string {
  const resolvedBase = path.resolve(baseDir);
  const resolvedTarget = path.resolve(targetPath);
  if (!resolvedTarget.startsWith(resolvedBase + path.sep)) {
    throw new Error('Access outside permitted workspace directory is not allowed.');
  }
  return resolvedTarget;
}

export function ensureDirectories(): void {
  for (const dir of [QUEUE_DIR, SENT_DIR, LOGS_DIR, UPLOADS_DIR, DATA_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

export function appendAuditLog(entry: Omit<AuditLogEntry, 'timestamp'>): AuditLogEntry {
  ensureDirectories();
  const fullEntry: AuditLogEntry = {
    timestamp: new Date().toISOString(),
    ...entry,
  };
  const dateKey = formatLocalDateKey();
  const logFile = assertInsideDir(path.join(LOGS_DIR, `whatsapp_${dateKey}.jsonl`), LOGS_DIR);
  fs.appendFileSync(logFile, JSON.stringify(fullEntry) + '\n', 'utf8');
  return fullEntry;
}

export function listLogDates(): string[] {
  ensureDirectories();
  const files = fs.readdirSync(LOGS_DIR);
  const dates: string[] = [];
  for (const file of files) {
    const match = /^whatsapp_(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(file);
    if (match) dates.push(match[1]);
  }
  const today = formatLocalDateKey();
  if (!dates.includes(today)) dates.push(today);
  return dates.sort().reverse();
}

export function readAuditLogs(dateKey?: string, limit = 200): AuditLogEntry[] {
  ensureDirectories();
  const targetDate = dateKey && isValidLogDate(dateKey) ? dateKey : formatLocalDateKey();
  const logFile = assertInsideDir(path.join(LOGS_DIR, `whatsapp_${targetDate}.jsonl`), LOGS_DIR);
  if (!fs.existsSync(logFile)) return [];
  const raw = fs.readFileSync(logFile, 'utf8');
  const lines = raw.split('\n').filter((line) => line.trim().length > 0);
  const parsed: AuditLogEntry[] = [];
  for (const line of lines) {
    try {
      parsed.push(JSON.parse(line) as AuditLogEntry);
    } catch {
      // Skip malformed line safely
    }
  }
  return parsed.reverse().slice(0, limit);
}

export function countSentToday(): number {
  const logs = readAuditLogs(formatLocalDateKey(), 5000);
  return logs.filter((item) => item.event === 'sent').length;
}

function defaultState(): StudioState {
  const dailyLimitEnv = Number(process.env.DAILY_SEND_LIMIT);
  const dailyLimit = Number.isFinite(dailyLimitEnv) && dailyLimitEnv >= 5 ? Math.min(500, dailyLimitEnv) : 50;
  const metaConfigured = Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);

  return {
    safety: {
      dryRunRequired: true,
      minDelaySec: 6,
      maxDelaySec: 14,
      dailyLimit,
      sendingMode: metaConfigured ? 'meta_cloud_api' : 'whatsapp_web',
    },
    watcher: {
      enabled: true,
      mode: 'auto_reply',
      companyId: COMPANY_PRESETS[0].id,
      replyLanguageMode: 'Auto',
      followUpEnabled: true,
      followUpDelayMin: 15,
      followUpMaxAttempts: 1,
      followUpsSentCount: 0,
      pollIntervalSec: 10,
      autoRepliedCount: 0,
    },
    processedMessageKeys: [],
    inbox: [
      {
        id: 'msg_1001',
        phone: '+919830144210',
        customerName: 'Subrata Chatterjee',
        companyId: 'biswaz-interior',
        language: 'Bengali',
        incomingText: 'Dada, 1200 sq ft duplex barir 3D home plan aar front elevation korte koto khoroch porbe?',
        receivedAt: new Date(Date.now() - 14 * 60_000).toISOString(),
        unread: true,
        status: 'unread',
      },
      {
        id: 'msg_1002',
        phone: '+919732188904',
        customerName: 'Ananya Saha',
        companyId: 'super-marble-karimpur',
        language: 'Bengali',
        incomingText: 'Karimpur showroom-e 4x2 Italian finish vitrified tiles aar black galaxy granite stock ache ki?',
        receivedAt: new Date(Date.now() - 32 * 60_000).toISOString(),
        unread: true,
        status: 'unread',
      },
      {
        id: 'msg_1003',
        phone: '+919007622319',
        customerName: 'Rohan Biswas',
        companyId: 'hs-fit-club',
        language: 'English',
        incomingText: 'Hi! What are the evening batch timings and 3-month transformation fees at H&S Fit Club?',
        receivedAt: new Date(Date.now() - 55 * 60_000).toISOString(),
        unread: true,
        status: 'unread',
      },
      {
        id: 'msg_1004',
        phone: '+918910455812',
        customerName: 'Imran Sk',
        companyId: 'jobwala-eit',
        language: 'Hindi',
        incomingText: 'Sir, Dubai ya Europe driver aur technician work permit ke liye kya documents lagte hain?',
        receivedAt: new Date(Date.now() - 95 * 60_000).toISOString(),
        unread: true,
        status: 'unread',
      },
    ],
  };
}

export function loadState(): StudioState {
  ensureDirectories();
  if (!fs.existsSync(STATE_FILE)) {
    const initial = defaultState();
    saveState(initial);
    seedInitialJobs();
    return initial;
  }
  try {
    const raw = fs.readFileSync(STATE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as StudioState;
    return {
      ...defaultState(),
      ...parsed,
      safety: {
        ...defaultState().safety,
        ...(parsed.safety ?? {}),
      },
      watcher: {
        ...defaultState().watcher,
        ...(parsed.watcher ?? {}),
      },
      processedMessageKeys: Array.isArray(parsed.processedMessageKeys) ? parsed.processedMessageKeys : [],
      inbox: Array.isArray(parsed.inbox) ? parsed.inbox : defaultState().inbox,
    };
  } catch {
    const fallback = defaultState();
    saveState(fallback);
    return fallback;
  }
}

export function saveState(state: StudioState): void {
  ensureDirectories();
  fs.writeFileSync(STATE_FILE, JSON.stringify(state, null, 2), 'utf8');
}

function writeJobFile(dir: string, job: QueueJob): void {
  if (!isValidJobId(job.id)) {
    throw new Error('Invalid job identifier.');
  }
  const filePath = assertInsideDir(path.join(dir, `${job.id}.json`), dir);
  fs.writeFileSync(filePath, JSON.stringify(job, null, 2), 'utf8');
}

function readJobsFromDir(dir: string): QueueJob[] {
  ensureDirectories();
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json'));
  const jobs: QueueJob[] = [];
  for (const file of files) {
    try {
      const fullPath = assertInsideDir(path.join(dir, file), dir);
      const raw = fs.readFileSync(fullPath, 'utf8');
      jobs.push(JSON.parse(raw) as QueueJob);
    } catch {
      // Ignore unreadable file
    }
  }
  return jobs.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
}

function seedInitialJobs(): void {
  const existingQueue = readJobsFromDir(QUEUE_DIR);
  const existingSent = readJobsFromDir(SENT_DIR);
  if (existingQueue.length > 0 || existingSent.length > 0) return;

  const now = Date.now();
  const pendingSeeds: Omit<QueueJob, 'renderedMessage'>[] = [
    {
      id: 'job_seed_interior_01',
      phone: '+919830011245',
      name: 'Tapas Mondal',
      message:
        'Nomoshkar {name}, Biswaz Interior & Home Plan theke bolchi. Apnar 3D Front Elevation aar Vastu floor plan-er free consultation slot ei shoptaho khola ache. Amader brochure dekhe reply korben! 🏡',
      mediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\3D_Duplex_Home_Plan_Brochure.pdf',
      mediaType: 'pdf',
      mediaLabel: '3D_Duplex_Home_Plan_Brochure.pdf',
      companyId: 'biswaz-interior',
      status: 'pending',
      source: 'studio',
      createdAt: new Date(now - 25 * 60_000).toISOString(),
      updatedAt: new Date(now - 25 * 60_000).toISOString(),
    },
    {
      id: 'job_seed_marble_02',
      phone: '+919733204518',
      name: 'Sourav Ghosh',
      message:
        'Nomoshkar {name}, Super Marble Karimpur showroom-e notun Italian finish 4x2 tiles aar kitchen granite stock esheche. Direct builder rate paben — showroom visit korte reply korun ✨',
      mediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\Italian_Marble_New_Arrival.jpg',
      mediaType: 'image',
      mediaLabel: 'Italian_Marble_New_Arrival.jpg',
      companyId: 'super-marble-karimpur',
      status: 'pending',
      source: 'csv',
      createdAt: new Date(now - 18 * 60_000).toISOString(),
      updatedAt: new Date(now - 18 * 60_000).toISOString(),
    },
    {
      id: 'job_seed_growth_03',
      phone: '+919831944012',
      name: 'Debashis Roy',
      message:
        'Hi {name}, Biswaz Growth Academy here. Your sample AI Multi-Agent WhatsApp workflow blueprint is ready — reply YES if you want a quick 15-minute live walkthrough this week.',
      mediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\AI_MultiAgent_CaseStudy.pdf',
      mediaType: 'pdf',
      mediaLabel: 'AI_MultiAgent_CaseStudy.pdf',
      companyId: 'biswaz-growth-academy',
      status: 'pending',
      source: 'ai_manager',
      createdAt: new Date(now - 8 * 60_000).toISOString(),
      updatedAt: new Date(now - 8 * 60_000).toISOString(),
    },
  ];

  const sentSeeds: Omit<QueueJob, 'renderedMessage'>[] = [
    {
      id: 'job_seed_sent_01',
      phone: '+919007412908',
      name: 'Priyanka Sarkar',
      message:
        'Hi {name}, your 1-day complimentary trial pass for H&S Fit Club Karimpur is confirmed for tomorrow 6:30 PM. See you at the studio! 💪',
      mediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\HS_Fit_Club_Transformation_Reel.mp4',
      mediaType: 'video',
      mediaLabel: 'HS_Fit_Club_Transformation_Reel.mp4',
      companyId: 'hs-fit-club',
      status: 'sent',
      source: 'studio',
      modeUsed: 'whatsapp_web',
      simulatedDelaySec: 9,
      createdAt: new Date(now - 120 * 60_000).toISOString(),
      updatedAt: new Date(now - 115 * 60_000).toISOString(),
      sentAt: new Date(now - 115 * 60_000).toISOString(),
    },
    {
      id: 'job_seed_sent_02',
      phone: '+918910332198',
      name: 'Sajid Hossain',
      message:
        'Namaste {name}, Jobwala / EIT ki taraf se verified Gulf technician interview slot Friday 11 AM ko scheduled hai. Please apna updated CV share karein.',
      mediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\Overseas_Hiring_Bulletin.pdf',
      mediaType: 'pdf',
      mediaLabel: 'Overseas_Hiring_Bulletin.pdf',
      companyId: 'jobwala-eit',
      status: 'sent',
      source: 'ai_manager',
      modeUsed: 'whatsapp_web',
      simulatedDelaySec: 11,
      createdAt: new Date(now - 160 * 60_000).toISOString(),
      updatedAt: new Date(now - 150 * 60_000).toISOString(),
      sentAt: new Date(now - 150 * 60_000).toISOString(),
    },
  ];

  for (const item of pendingSeeds) {
    writeJobFile(QUEUE_DIR, {
      ...item,
      renderedMessage: interpolateMessage(item.message, item.name),
    });
  }

  for (const item of sentSeeds) {
    writeJobFile(SENT_DIR, {
      ...item,
      renderedMessage: interpolateMessage(item.message, item.name),
    });
  }

  appendAuditLog({
    event: 'sent',
    jobId: 'job_seed_sent_01',
    phone: '+919007412908',
    mode: 'whatsapp_web',
    source: 'studio',
    detail: 'Delivered H&S Fit Club trial pass with transformation reel (9s delay).',
  });
  appendAuditLog({
    event: 'ai_manager_push',
    jobId: 'job_seed_growth_03',
    phone: '+919831944012',
    source: 'ai_manager',
    detail: 'Queued automated notification from D:\\AI MANAGER for Biswaz Growth Academy.',
  });
}

export function getAllJobs(): {
  pending: QueueJob[];
  failed: QueueJob[];
  sent: QueueJob[];
} {
  ensureDirectories();
  loadState(); // Ensures first-boot seeding runs once
  const queuedFiles = readJobsFromDir(QUEUE_DIR);
  const sentFiles = readJobsFromDir(SENT_DIR);

  const pending = queuedFiles.filter((j) => j.status === 'pending');
  const failed = queuedFiles.filter((j) => j.status === 'failed');
  const sent = sentFiles;

  return { pending, failed, sent };
}

export function enqueueJob(input: {
  phone: string;
  name?: string;
  message: string;
  mediaPath?: string;
  mediaLabel?: string;
  companyId?: string;
  source?: 'studio' | 'csv' | 'ai_manager';
}): QueueJob {
  ensureDirectories();
  const normalizedPhone = normalizePhone(input.phone);
  const cleanMessage = (input.message ?? '').trim();
  if (!cleanMessage) {
    throw new Error('Message text is required.');
  }

  const name = (input.name ?? '').trim() || 'Valued Client';
  const mediaPath = (input.mediaPath ?? '').trim();
  const mediaType = detectMediaType(mediaPath || input.mediaLabel);
  const nowIso = new Date().toISOString();
  const id = `job_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;

  const job: QueueJob = {
    id,
    phone: normalizedPhone,
    name,
    message: cleanMessage,
    renderedMessage: interpolateMessage(cleanMessage, name),
    mediaPath,
    mediaType,
    mediaLabel: input.mediaLabel || (mediaPath ? path.basename(mediaPath.replace(/\\/g, '/')) : undefined),
    companyId: input.companyId || COMPANY_PRESETS[0].id,
    status: 'pending',
    source: input.source || 'studio',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  writeJobFile(QUEUE_DIR, job);
  appendAuditLog({
    event: job.source === 'ai_manager' ? 'ai_manager_push' : 'enqueue',
    jobId: job.id,
    phone: job.phone,
    source: job.source,
    detail: `Queued message for ${job.name} (${job.phone})${job.mediaLabel ? ` with ${job.mediaLabel}` : ''}.`,
  });

  return job;
}

export function markJobSent(job: QueueJob, modeUsed: 'whatsapp_web' | 'meta_cloud_api', delaySec: number): QueueJob {
  if (!isValidJobId(job.id)) throw new Error('Invalid job ID');
  const nowIso = new Date().toISOString();
  const updated: QueueJob = {
    ...job,
    status: 'sent',
    modeUsed,
    simulatedDelaySec: delaySec,
    sentAt: nowIso,
    updatedAt: nowIso,
    error: undefined,
  };

  const srcFile = assertInsideDir(path.join(QUEUE_DIR, `${job.id}.json`), QUEUE_DIR);
  const destFile = assertInsideDir(path.join(SENT_DIR, `${job.id}.json`), SENT_DIR);

  fs.writeFileSync(destFile, JSON.stringify(updated, null, 2), 'utf8');
  if (fs.existsSync(srcFile)) {
    fs.unlinkSync(srcFile);
  }

  appendAuditLog({
    event: 'sent',
    jobId: updated.id,
    phone: updated.phone,
    mode: modeUsed,
    source: updated.source,
    detail: `Moved queue/${updated.id}.json -> sent/${updated.id}.json via ${modeUsed} (${delaySec}s delay).`,
  });

  return updated;
}

export function markJobFailed(job: QueueJob, modeUsed: 'whatsapp_web' | 'meta_cloud_api', errorMessage: string): QueueJob {
  if (!isValidJobId(job.id)) throw new Error('Invalid job ID');
  const updated: QueueJob = {
    ...job,
    status: 'failed',
    modeUsed,
    error: errorMessage,
    updatedAt: new Date().toISOString(),
  };

  writeJobFile(QUEUE_DIR, updated);
  appendAuditLog({
    event: 'failed',
    jobId: updated.id,
    phone: updated.phone,
    mode: modeUsed,
    source: updated.source,
    detail: `Failed to deliver to ${updated.phone}: ${errorMessage}`,
  });

  return updated;
}

export function deleteQueuedJob(id: string): boolean {
  if (!isValidJobId(id)) {
    throw new Error('Invalid job identifier.');
  }
  const filePath = assertInsideDir(path.join(QUEUE_DIR, `${id}.json`), QUEUE_DIR);
  if (!fs.existsSync(filePath)) return false;
  fs.unlinkSync(filePath);
  return true;
}

export function retryFailedJob(id: string): QueueJob | null {
  if (!isValidJobId(id)) {
    throw new Error('Invalid job identifier.');
  }
  const filePath = assertInsideDir(path.join(QUEUE_DIR, `${id}.json`), QUEUE_DIR);
  if (!fs.existsSync(filePath)) return null;
  const job = JSON.parse(fs.readFileSync(filePath, 'utf8')) as QueueJob;
  const updated: QueueJob = {
    ...job,
    status: 'pending',
    error: undefined,
    updatedAt: new Date().toISOString(),
  };
  writeJobFile(QUEUE_DIR, updated);
  return updated;
}

export function saveUploadedMedia(originalFilename: string, base64Data: string): {
  filePath: string;
  fileName: string;
  mediaType: 'image' | 'pdf' | 'video' | 'none';
  sizeBytes: number;
} {
  ensureDirectories();
  const baseName = path.basename(originalFilename || 'attachment');
  if (!isAllowedMediaExtension(baseName)) {
    throw new Error('Only .jpg, .jpeg, .png, .pdf, and .mp4 media attachments are permitted.');
  }

  const cleanBase64 = base64Data.includes(',') ? base64Data.split(',')[1] : base64Data;
  const buffer = Buffer.from(cleanBase64, 'base64');
  const maxBytes = 15 * 1024 * 1024; // 15 MB
  if (buffer.length === 0 || buffer.length > maxBytes) {
    throw new Error('Media attachment must be between 1 byte and 15 MB.');
  }

  const ext = path.extname(baseName).toLowerCase();
  const safeSlug = path
    .basename(baseName, ext)
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 40);
  const storedName = `${safeSlug || 'media'}_${Date.now()}_${crypto.randomBytes(2).toString('hex')}${ext}`;
  const fullPath = assertInsideDir(path.join(UPLOADS_DIR, storedName), UPLOADS_DIR);
  fs.writeFileSync(fullPath, buffer);

  return {
    filePath: fullPath,
    fileName: baseName,
    mediaType: detectMediaType(storedName),
    sizeBytes: buffer.length,
  };
}

export function updateSafetySettings(patch: Partial<SafetyConfig>): SafetyConfig {
  const state = loadState();
  const bounds = clampDelayBounds(
    patch.minDelaySec ?? state.safety.minDelaySec,
    patch.maxDelaySec ?? state.safety.maxDelaySec
  );
  const dailyLimit = Math.max(5, Math.min(500, Math.round(Number(patch.dailyLimit ?? state.safety.dailyLimit) || 50)));
  const sendingMode =
    patch.sendingMode === 'meta_cloud_api' || patch.sendingMode === 'whatsapp_web'
      ? patch.sendingMode
      : state.safety.sendingMode;

  state.safety = {
    dryRunRequired: patch.dryRunRequired !== undefined ? Boolean(patch.dryRunRequired) : state.safety.dryRunRequired,
    minDelaySec: bounds.minDelaySec,
    maxDelaySec: bounds.maxDelaySec,
    dailyLimit,
    sendingMode,
  };

  saveState(state);
  appendAuditLog({
    event: 'settings_update',
    mode: state.safety.sendingMode,
    detail: `Updated safety controls: mode=${state.safety.sendingMode}, delay=${bounds.minDelaySec}-${bounds.maxDelaySec}s, dailyLimit=${dailyLimit}, dryRun=${state.safety.dryRunRequired}.`,
  });
  return state.safety;
}

export function recordDryRunTimestamp(): string {
  const state = loadState();
  const ts = new Date().toISOString();
  state.lastDryRunAt = ts;
  saveState(state);
  return ts;
}
