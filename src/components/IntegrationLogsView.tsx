import { useEffect, useState } from 'react';
import { Check, Copy, RefreshCw, Send, Terminal } from 'lucide-react';
import type { AuditLogEntry, HealthResponse } from '../shared/types';
import { studioApi } from '../lib/api';

interface IntegrationLogsViewProps {
  health: HealthResponse;
  onRefreshAll: () => Promise<void>;
}

const WINDOWS_SETUP_CMD = `mkdir "D:\\AI\\WHATSAPP AUTOMATION" -Force
cd "D:\\AI\\WHATSAPP AUTOMATION"
npm install
Copy-Item .env.example .env
# Edit .env: set GEMINI_API_KEY and PORT=3095
# Optional for Meta Cloud API: WHATSAPP_TOKEN, WHATSAPP_PHONE_ID, WHATSAPP_VERIFY_TOKEN
$env:PORT="3095"; npm run dev`;

const AI_MANAGER_SNIPPET = `$payload = @{
  phone     = "9830012345"
  name      = "Subrata Das"
  companyId = "biswaz-interior"
  message   = "Nomoshkar {name}, apnar 3D Home Plan render ready hoyeche! Attached file-ta dekhe feedback janaben."
  mediaPath = "D:\\AI MANAGER\\exports\\3D_Home_Plan_Render.pdf"
  source    = "ai_manager"
} | ConvertTo-Json

Invoke-RestMethod -Uri "http://127.0.0.1:3095/api/queue" -Method POST -ContentType "application/json" -Body $payload`;

export function IntegrationLogsView({ health, onRefreshAll }: IntegrationLogsViewProps) {
  const [logDates, setLogDates] = useState<string[]>([]);
  const [selectedDate, setSelectedDate] = useState<string>('');
  const [logFileName, setLogFileName] = useState<string>('logs/whatsapp_YYYY-MM-DD.jsonl');
  const [logs, setLogs] = useState<AuditLogEntry[]>([]);
  const [eventFilter, setEventFilter] = useState<string>('all');
  const [pushingTest, setPushingTest] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const loadLogs = async (date?: string) => {
    const res = await studioApi.getLogs(date);
    setLogDates(res.dates);
    setSelectedDate(res.activeDate);
    setLogFileName(res.fileName);
    setLogs(res.entries);
  };

  useEffect(() => {
    void loadLogs();
  }, []);

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // Ignore
    }
  };

  const handleSimulateAiManagerPush = async () => {
    setPushingTest(true);
    setTestResult(null);
    try {
      const res = await studioApi.enqueueJob({
        phone: '9830044510',
        name: 'Pradip Karmakar',
        companyId: 'biswaz-interior',
        message:
          'Nomoshkar {name}, D:\\AI MANAGER theke apnar notun 3D Home Plan & Elevation Reel render complete hoyeche. File-ta dekhe reply korben! 🏡',
        mediaPath: 'D:\\AI MANAGER\\exports\\3D_Home_Plan_Pradip.pdf',
        mediaLabel: '3D_Home_Plan_Pradip.pdf',
        source: 'ai_manager',
      });
      setTestResult(
        JSON.stringify(
          {
            status: 201,
            queuedJobId: res.job.id,
            phone: res.job.phone,
            file: `queue/${res.job.id}.json`,
            pendingCount: res.health.queue.pending,
          },
          null,
          2
        )
      );
      await Promise.all([onRefreshAll(), loadLogs(selectedDate || undefined)]);
    } catch (err) {
      setTestResult(`Error: ${err instanceof Error ? err.message : 'Push failed'}`);
    } finally {
      setPushingTest(false);
    }
  };

  const filteredLogs = eventFilter === 'all' ? logs : logs.filter((entry) => entry.event === eventFilter);

  return (
    <div className="space-y-6">
      {/* AI Manager REST Integration & Live Test */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        <section className="glass-panel flex flex-col justify-between rounded-3xl p-6 lg:col-span-6">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">D:\AI MANAGER REST Integration</h2>
              <span className="font-mono text-xs text-teal-300">Port 3095 Local</span>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">
              Expose <code className="font-mono text-teal-300">GET /api/health</code> and{' '}
              <code className="font-mono text-teal-300">POST /api/queue</code> so{' '}
              <code className="font-mono text-teal-300">D:\AI MANAGER</code> can check session status and trigger
              automated client notifications whenever a 3D Home Plan or Reel finishes rendering.
            </p>

            {/* Live Health Snapshot JSON */}
            <div className="mt-4">
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-teal-300">GET /api/health (Live Snapshot)</span>
                <button
                  type="button"
                  onClick={() => void onRefreshAll()}
                  className="inline-flex items-center gap-1 text-[11px] text-slate-300 hover:text-white"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Refresh</span>
                </button>
              </div>
              <pre className="glass-well mt-1.5 max-h-48 overflow-auto rounded-2xl p-3.5 font-mono text-[11px] leading-relaxed text-teal-100">
                {JSON.stringify(
                  {
                    ok: health.ok,
                    whatsappWeb: health.whatsappWeb.status,
                    metaCloudApi: health.metaCloudApi.configured,
                    geminiModel: health.gemini.model,
                    activeMode: health.activeMode,
                    queue: health.queue,
                    remainingToday: health.safety.remainingToday,
                  },
                  null,
                  2
                )}
              </pre>
            </div>

            {testResult && (
              <div className="mt-4">
                <span className="font-mono text-[11px] text-teal-300">POST /api/queue Response</span>
                <pre className="glass-well mt-1.5 overflow-auto rounded-2xl p-3 font-mono text-[11px] text-teal-100">
                  {testResult}
                </pre>
              </div>
            )}
          </div>

          <div className="mt-5 border-t border-white/10 pt-4">
            <button
              type="button"
              disabled={pushingTest}
              onClick={handleSimulateAiManagerPush}
              className="glass-btn-primary inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs whitespace-nowrap"
            >
              <Send className="h-3.5 w-3.5" />
              <span>
                {pushingTest
                  ? 'Pushing to /api/queue...'
                  : 'Test Push: Notify Client "3D Home Plan Ready"'}
              </span>
            </button>
          </div>
        </section>

        {/* Windows Setup & PowerShell Snippets */}
        <section className="glass-panel flex flex-col justify-between rounded-3xl p-6 lg:col-span-6">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">Windows Setup (D:\AI\WHATSAPP AUTOMATION)</h2>
              <Terminal className="h-4 w-4 text-teal-300" aria-hidden="true" />
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">Step-by-Step PowerShell Commands</span>
                <button
                  type="button"
                  onClick={() => handleCopy('setup', WINDOWS_SETUP_CMD)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-300 hover:text-teal-200"
                >
                  {copiedKey === 'setup' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedKey === 'setup' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="glass-well mt-1.5 overflow-x-auto rounded-2xl p-3.5 font-mono text-[11px] leading-relaxed text-slate-200">
                {WINDOWS_SETUP_CMD}
              </pre>
            </div>

            <div>
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-slate-200">D:\AI MANAGER Webhook Push Snippet</span>
                <button
                  type="button"
                  onClick={() => handleCopy('manager', AI_MANAGER_SNIPPET)}
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-teal-300 hover:text-teal-200"
                >
                  {copiedKey === 'manager' ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                  <span>{copiedKey === 'manager' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <pre className="glass-well mt-1.5 overflow-x-auto rounded-2xl p-3.5 font-mono text-[11px] leading-relaxed text-slate-200">
                {AI_MANAGER_SNIPPET}
              </pre>
            </div>
          </div>
        </section>
      </div>

      {/* JSONL Audit Log Viewer */}
      <section aria-labelledby="logs-heading" className="glass-panel rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="logs-heading" className="text-lg font-bold text-white">
              JSONL Activity Audit Log
            </h2>
            <p className="mt-0.5 font-mono text-xs text-teal-300/85">{logFileName}</p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <select
              aria-label="Filter log date"
              value={selectedDate}
              onChange={(e) => void loadLogs(e.target.value)}
              className="glass-well rounded-xl px-3 py-1.5 font-mono text-xs text-white focus:outline-none"
            >
              {logDates.map((d) => (
                <option key={d} value={d} className="bg-[#0b1322] text-slate-100">
                  {d}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter log event type"
              value={eventFilter}
              onChange={(e) => setEventFilter(e.target.value)}
              className="glass-well rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none"
            >
              <option value="all" className="bg-[#0b1322] text-slate-100">All Events</option>
              <option value="sent" className="bg-[#0b1322] text-slate-100">Sent</option>
              <option value="dry_run" className="bg-[#0b1322] text-slate-100">Dry-Run</option>
              <option value="enqueue" className="bg-[#0b1322] text-slate-100">Enqueued</option>
              <option value="ai_manager_push" className="bg-[#0b1322] text-slate-100">AI Manager Push</option>
              <option value="auto_reply_sent" className="bg-[#0b1322] text-slate-100">Auto-Reply Sent</option>
              <option value="failed" className="bg-[#0b1322] text-slate-100">Failed</option>
            </select>

            <button
              type="button"
              onClick={() => void loadLogs(selectedDate || undefined)}
              className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5 text-teal-300" />
              <span>Reload Log</span>
            </button>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          {filteredLogs.length === 0 ? (
            <div className="glass-well rounded-2xl px-5 py-8 text-center text-xs text-slate-400">
              No audit events recorded for this date and filter yet.
            </div>
          ) : (
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="pb-2.5 pr-4 font-medium">Timestamp</th>
                  <th className="pb-2.5 pr-4 font-medium">Event</th>
                  <th className="pb-2.5 pr-4 font-medium">Target</th>
                  <th className="pb-2.5 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07] font-mono text-[11px]">
                {filteredLogs.map((entry, idx) => (
                  <tr key={`${entry.timestamp}-${idx}`} className="hover:bg-white/[0.03]">
                    <td className="py-2.5 pr-4 text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(entry.timestamp).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td className="py-2.5 pr-4 whitespace-nowrap">
                      <span
                        className={
                          entry.event === 'failed'
                            ? 'text-rose-400'
                            : entry.event === 'sent' || entry.event === 'auto_reply_sent'
                              ? 'text-teal-300'
                              : 'text-sky-200'
                        }
                      >
                        {entry.event}
                      </span>
                    </td>
                    <td className="py-2.5 pr-4 text-slate-300 tabular-nums whitespace-nowrap">
                      {entry.phone || entry.source || '—'}
                    </td>
                    <td className="py-2.5 font-sans text-xs text-slate-200">{entry.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>
    </div>
  );
}
