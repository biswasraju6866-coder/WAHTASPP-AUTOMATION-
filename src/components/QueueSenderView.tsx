import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileSpreadsheet,
  FileText,
  Film,
  Image as ImageIcon,
  Paperclip,
  Play,
  Plus,
  RotateCcw,
  ShieldCheck,
  Square,
  Trash2,
  Upload,
} from 'lucide-react';
import { COMPANY_PRESETS, getCompanyPresetById } from '../shared/presets';
import type { DryRunPreviewItem, HealthResponse, QueueJob } from '../shared/types';
import { studioApi } from '../lib/api';

interface QueueSenderViewProps {
  health: HealthResponse;
  pending: QueueJob[];
  sent: QueueJob[];
  failed: QueueJob[];
  prefill: {
    companyId: string;
    message: string;
    mediaPath: string;
    mediaLabel: string;
  } | null;
  onClearPrefill: () => void;
  onRefreshAll: () => Promise<void>;
}

const SAMPLE_CSV = `phone,name,message,media
9830055412,Anirban Mukherjee,"Nomoshkar {name}, Biswaz Interior & Home Plan-er notun 3D Duplex Elevation ready ache. Brochure dekhun!",D:\\AI\\WHATSAPP AUTOMATION\\media\\3D_Duplex_Home_Plan_Brochure.pdf
+91 97321 66789,Moumita Paul,"Nomoshkar {name}, Super Marble Karimpur showroom-e notun Italian finish 4x2 tiles esheche — builder rate-e paben.",D:\\AI\\WHATSAPP AUTOMATION\\media\\Italian_Marble_New_Arrival.jpg
9007188234,Koushik Dey,"Hi {name}, H&S Fit Club Karimpur new morning transformation batch starts Monday. Reply YES for a free 1-day trial.",D:\\AI\\WHATSAPP AUTOMATION\\media\\HS_Fit_Club_Transformation_Reel.mp4`;

export function QueueSenderView({
  health,
  pending,
  sent,
  failed,
  prefill,
  onClearPrefill,
  onRefreshAll,
}: QueueSenderViewProps) {
  const [inputMode, setInputMode] = useState<'single' | 'csv'>('single');
  const [queueTab, setQueueTab] = useState<'pending' | 'sent' | 'failed'>('pending');

  // Single contact form state
  const [companyId, setCompanyId] = useState<string>(prefill?.companyId || COMPANY_PRESETS[0].id);
  const [phone, setPhone] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [message, setMessage] = useState<string>(prefill?.message || '');
  const [mediaPath, setMediaPath] = useState<string>(prefill?.mediaPath || '');
  const [mediaLabel, setMediaLabel] = useState<string>(prefill?.mediaLabel || '');
  const [uploadingMedia, setUploadingMedia] = useState<boolean>(false);

  // CSV bulk form state
  const [csvText, setCsvText] = useState<string>('');
  const [csvCompanyId, setCsvCompanyId] = useState<string>(COMPANY_PRESETS[0].id);
  const [csvFeedback, setCsvFeedback] = useState<string | null>(null);

  // Safety settings form state
  const [minDelaySec, setMinDelaySec] = useState<number>(health.safety.minDelaySec);
  const [maxDelaySec, setMaxDelaySec] = useState<number>(health.safety.maxDelaySec);
  const [dailyLimit, setDailyLimit] = useState<number>(health.safety.dailyLimit);
  const [dryRunRequired, setDryRunRequired] = useState<boolean>(health.safety.dryRunRequired);
  const [savingSafety, setSavingSafety] = useState<boolean>(false);

  // Dry-run & Dispatch state
  const [dryRunPreview, setDryRunPreview] = useState<DryRunPreviewItem[] | null>(null);
  const [dryRunVerified, setDryRunVerified] = useState<boolean>(Boolean(health.safety.lastDryRunAt));
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  const mediaFileInputRef = useRef<HTMLInputElement | null>(null);
  const csvFileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!prefill) return;
    setCompanyId(prefill.companyId);
    setMessage(prefill.message);
    setMediaPath(prefill.mediaPath);
    setMediaLabel(prefill.mediaLabel);
  }, [prefill]);

  const applyWriterPrefill = () => {
    if (!prefill) return;
    setCompanyId(prefill.companyId);
    setMessage(prefill.message);
    setMediaPath(prefill.mediaPath);
    setMediaLabel(prefill.mediaLabel);
    onClearPrefill();
  };

  const handleMediaFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadingMedia(true);
    setBanner(null);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read attachment file.'));
        reader.readAsDataURL(file);
      });
      const uploaded = await studioApi.uploadMedia({ fileName: file.name, base64Data });
      setMediaPath(uploaded.filePath);
      setMediaLabel(uploaded.fileName);
      setBanner({
        type: 'success',
        text: `Attached ${uploaded.fileName} (${Math.max(1, Math.round(uploaded.sizeBytes / 1024))} KB) inside uploads/.`,
      });
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Attachment upload failed.' });
    } finally {
      setUploadingMedia(false);
    }
  };

  const handleAddSingle = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusyAction('enqueue');
    setBanner(null);
    try {
      const res = await studioApi.enqueueJob({
        phone,
        name,
        message,
        mediaPath,
        mediaLabel: mediaLabel || undefined,
        companyId,
        source: 'studio',
      });
      setPhone('');
      setName('');
      setDryRunVerified(false);
      setDryRunPreview(null);
      setQueueTab('pending');
      setBanner({
        type: 'success',
        text: `Queued ${res.job.name} (${res.job.phone}) inside queue/${res.job.id}.json.`,
      });
      await onRefreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Could not add contact.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCsvFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => setCsvText(String(reader.result || ''));
    reader.readAsText(file);
  };

  const handleImportCsv = async () => {
    setBusyAction('csv');
    setBanner(null);
    setCsvFeedback(null);
    try {
      const res = await studioApi.importCsv({
        csvText,
        companyId: csvCompanyId,
        fallbackMessage: message,
      });
      setDryRunVerified(false);
      setDryRunPreview(null);
      setQueueTab('pending');
      const errNote = res.errors.length > 0 ? ` (${res.errors.length} row(s) skipped)` : '';
      setCsvFeedback(`Imported ${res.importedCount} contact(s) into queue/${errNote}.`);
      setBanner({
        type: 'success',
        text: `Bulk CSV added ${res.importedCount} job(s) with +91 phone normalization${errNote}.`,
      });
      await onRefreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'CSV import failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveSafety = async () => {
    setSavingSafety(true);
    setBanner(null);
    try {
      const res = await studioApi.updateSettings({
        minDelaySec,
        maxDelaySec,
        dailyLimit,
        dryRunRequired,
      });
      setMinDelaySec(res.safety.minDelaySec);
      setMaxDelaySec(res.safety.maxDelaySec);
      setDailyLimit(res.safety.dailyLimit);
      setDryRunRequired(res.safety.dryRunRequired);
      setBanner({
        type: 'success',
        text: `Saved anti-ban controls (${res.safety.minDelaySec}–${res.safety.maxDelaySec}s delay, ${res.safety.dailyLimit}/day cap).`,
      });
      await onRefreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save safety controls.' });
    } finally {
      setSavingSafety(false);
    }
  };

  const handleDryRun = async () => {
    setBusyAction('dry_run');
    setBanner(null);
    try {
      const res = await studioApi.runDryRun();
      setDryRunPreview(res.preview);
      setDryRunVerified(true);
      setBanner({
        type: 'success',
        text: `Dry-Run Preview completed for ${res.preview.length} queued message(s). Live Dispatch is now unlocked.`,
      });
      await onRefreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Dry-Run failed.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartLiveDispatch = async () => {
    setBusyAction('dispatch');
    setBanner(null);
    try {
      await studioApi.startLiveDispatch();
      setBanner({
        type: 'success',
        text: `Live dispatch started via ${health.activeMode === 'meta_cloud_api' ? 'Meta Cloud API v20.0' : 'WhatsApp Web'} with ${health.safety.minDelaySec}–${health.safety.maxDelaySec}s human-like delays.`,
      });
      await onRefreshAll();
    } catch (err) {
      setBanner({ type: 'error', text: err instanceof Error ? err.message : 'Unable to start dispatch.' });
    } finally {
      setBusyAction(null);
    }
  };

  const handleStopDispatch = async () => {
    await studioApi.stopDispatch();
    await onRefreshAll();
  };

  const handleDeleteJob = async (jobId: string) => {
    await studioApi.deleteJob(jobId);
    await onRefreshAll();
  };

  const handleRetryJob = async (jobId: string) => {
    await studioApi.retryJob(jobId);
    await onRefreshAll();
  };

  const activeJobs = queueTab === 'pending' ? pending : queueTab === 'sent' ? sent : failed;
  const canStartLive =
    !health.dispatch.running &&
    pending.length > 0 &&
    (!dryRunRequired || dryRunVerified) &&
    health.safety.remainingToday > 0;

  return (
    <div className="space-y-6">
      {prefill && (
        <div className="glass-active flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-3.5">
          <div className="text-xs text-slate-200">
            New campaign draft ready from AI Writer for{' '}
            <strong className="font-semibold text-white">{getCompanyPresetById(prefill.companyId).name}</strong>.
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={applyWriterPrefill}
              className="glass-btn-primary rounded-xl px-3.5 py-1.5 text-xs whitespace-nowrap shrink-0"
            >
              Load Into Composer
            </button>
            <button
              type="button"
              onClick={onClearPrefill}
              className="glass-btn-secondary rounded-xl px-3 py-1.5 text-xs whitespace-nowrap shrink-0"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      {banner && (
        <div
          role={banner.type === 'error' ? 'alert' : 'status'}
          className={`flex items-center gap-2.5 rounded-2xl border px-4 py-3 text-xs backdrop-blur-md ${
            banner.type === 'error'
              ? 'border-rose-400/35 bg-rose-500/10 text-rose-200'
              : 'border-teal-400/35 bg-teal-500/10 text-teal-100'
          }`}
        >
          {banner.type === 'error' ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-300" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-teal-300" />
          )}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Top Grid: Contact/CSV Enqueue + Anti-Ban Safety Controls */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left: Single Contact / Bulk CSV Composer */}
        <section className="glass-panel flex flex-col rounded-3xl p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-white">Single & Bulk CSV Queue Sender</h2>
              <p className="mt-0.5 text-xs text-slate-400">
                Default +91 country normalization · Media attachments (.jpg, .png, .pdf, .mp4)
              </p>
            </div>

            <div className="glass-well flex items-center gap-1 rounded-2xl p-1">
              <button
                type="button"
                onClick={() => setInputMode('single')}
                aria-pressed={inputMode === 'single'}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  inputMode === 'single' ? 'glass-tab-active' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                Single Contact
              </button>
              <button
                type="button"
                onClick={() => setInputMode('csv')}
                aria-pressed={inputMode === 'csv'}
                className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                  inputMode === 'csv' ? 'glass-tab-active' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                Bulk CSV Upload
              </button>
            </div>
          </div>

          {inputMode === 'single' ? (
            <form onSubmit={handleAddSingle} className="mt-5 space-y-4">
              <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-3">
                <div>
                  <label htmlFor="single-phone" className="block text-xs font-medium text-slate-200">
                    WhatsApp Number (+91 default)
                  </label>
                  <input
                    id="single-phone"
                    type="text"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="9830012345"
                    className="glass-well mt-1.5 w-full rounded-xl px-3.5 py-2.5 font-mono text-sm text-white placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="single-name" className="block text-xs font-medium text-slate-200">
                    Recipient Name
                  </label>
                  <input
                    id="single-name"
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Subrata Das"
                    className="glass-well mt-1.5 w-full rounded-xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                  />
                </div>
                <div>
                  <label htmlFor="single-company" className="block text-xs font-medium text-slate-200">
                    Company Preset
                  </label>
                  <select
                    id="single-company"
                    value={companyId}
                    onChange={(e) => setCompanyId(e.target.value)}
                    className="glass-well mt-1.5 w-full rounded-xl px-3 py-2.5 text-xs text-white focus:outline-none"
                  >
                    {COMPANY_PRESETS.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[#0b1322] text-slate-100">
                        {p.shortName}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="single-message" className="block text-xs font-medium text-slate-200">
                  Message Text (supports <code className="font-mono text-teal-300">{'{name}'}</code>)
                </label>
                <textarea
                  id="single-message"
                  rows={3}
                  required
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder="Nomoshkar {name}, your 3D Home Plan brochure is attached..."
                  className="glass-well mt-1.5 w-full rounded-2xl px-3.5 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              {/* Media Attachment Selector */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <label htmlFor="single-media-path" className="block text-xs font-medium text-slate-200">
                    Media Attachment Path (Optional: .jpg, .png, .pdf, .mp4)
                  </label>
                  <input
                    id="single-media-path"
                    type="text"
                    value={mediaPath}
                    onChange={(e) => {
                      setMediaPath(e.target.value);
                      setMediaLabel('');
                    }}
                    placeholder="D:\AI\WHATSAPP AUTOMATION\media\brochure.pdf or upload file"
                    className="glass-well mt-1.5 w-full rounded-xl px-3.5 py-2 font-mono text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none"
                  />
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={mediaFileInputRef}
                    type="file"
                    accept=".jpg,.jpeg,.png,.pdf,.mp4"
                    className="hidden"
                    onChange={(e) => handleMediaFileChange(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    disabled={uploadingMedia}
                    onClick={() => mediaFileInputRef.current?.click()}
                    className="glass-btn-secondary inline-flex h-[38px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    <Paperclip className="h-3.5 w-3.5 text-teal-300" />
                    <span>{uploadingMedia ? 'Uploading...' : 'Attach File'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <span className="font-mono text-[11px] text-slate-400">
                  {mediaLabel ? `Attached: ${mediaLabel}` : 'Stored as JSON job in queue/'}
                </span>
                <button
                  type="submit"
                  disabled={busyAction === 'enqueue'}
                  className="glass-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs whitespace-nowrap shrink-0"
                >
                  <Plus className="h-4 w-4" />
                  <span>{busyAction === 'enqueue' ? 'Adding...' : 'Add to Pending Queue'}</span>
                </button>
              </div>
            </form>
          ) : (
            <div className="mt-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2.5">
                  <label htmlFor="csv-company" className="text-xs font-medium text-slate-200">
                    Company
                  </label>
                  <select
                    id="csv-company"
                    value={csvCompanyId}
                    onChange={(e) => setCsvCompanyId(e.target.value)}
                    className="glass-well rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none"
                  >
                    {COMPANY_PRESETS.map((p) => (
                      <option key={p.id} value={p.id} className="bg-[#0b1322] text-slate-100">
                        {p.shortName}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    ref={csvFileInputRef}
                    type="file"
                    accept=".csv,text/csv"
                    className="hidden"
                    onChange={(e) => handleCsvFileUpload(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={() => csvFileInputRef.current?.click()}
                    className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    <Upload className="h-3.5 w-3.5 text-teal-300" />
                    <span>Upload CSV File</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setCsvText(SAMPLE_CSV)}
                    className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-teal-300" />
                    <span>Load Sample CSV</span>
                  </button>
                </div>
              </div>

              <div>
                <label htmlFor="csv-textarea" className="block text-xs font-medium text-slate-200">
                  CSV Columns: <code className="font-mono text-teal-300">phone, name, message, media</code>
                </label>
                <textarea
                  id="csv-textarea"
                  rows={6}
                  value={csvText}
                  onChange={(e) => setCsvText(e.target.value)}
                  placeholder="phone,name,message,media&#10;9830012345,Subrata Da,&quot;Nomoshkar {name}, your 3D home plan is ready!&quot;,plan.pdf"
                  className="glass-well mt-1.5 w-full rounded-2xl px-3.5 py-2.5 font-mono text-xs leading-relaxed text-slate-100 placeholder:text-slate-500 focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-teal-200">{csvFeedback || 'Quotes and commas inside messages are supported.'}</span>
                <button
                  type="button"
                  disabled={!csvText.trim() || busyAction === 'csv'}
                  onClick={handleImportCsv}
                  className="glass-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs whitespace-nowrap shrink-0"
                >
                  <FileSpreadsheet className="h-4 w-4" />
                  <span>{busyAction === 'csv' ? 'Importing...' : 'Import CSV Into Queue'}</span>
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Right: Safety & Anti-Ban Control Center */}
        <section className="glass-panel flex flex-col justify-between rounded-3xl p-6 lg:col-span-5">
          <div>
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-white">Safety & Anti-Ban Controls</h2>
              <ShieldCheck className="h-5 w-5 text-teal-300" aria-hidden="true" />
            </div>
            <p className="mt-0.5 text-xs text-slate-400">
              Human-like random delays, daily send cap, and mandatory dry-run guard before live sending.
            </p>

            {/* Mandatory Dry-Run Toggle */}
            <div className="glass-well mt-5 flex items-center justify-between gap-3 rounded-2xl px-4 py-3">
              <div>
                <div className="text-xs font-semibold text-white">Mandatory Dry-Run Preview</div>
                <div className="mt-0.5 text-[11px] text-slate-400">
                  Require preview verification before live dispatch unlocks.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={dryRunRequired}
                aria-label="Toggle mandatory dry-run preview before live sending"
                onClick={() => setDryRunRequired((prev) => !prev)}
                className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors ${
                  dryRunRequired
                    ? 'border-teal-200/50 bg-gradient-to-r from-teal-300 to-sky-400'
                    : 'border-white/15 bg-white/10'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 rounded-full transition-transform ${
                    dryRunRequired ? 'translate-x-6 bg-[#031319]' : 'translate-x-1 bg-slate-300'
                  }`}
                />
              </button>
            </div>

            {/* Random Delay & Daily Limit Inputs */}
            <div className="mt-4 grid grid-cols-3 gap-3">
              <div>
                <label htmlFor="min-delay" className="block text-[11px] font-medium text-slate-300">
                  Min Delay (s)
                </label>
                <input
                  id="min-delay"
                  type="number"
                  min={4}
                  max={60}
                  value={minDelaySec}
                  onChange={(e) => setMinDelaySec(Number(e.target.value))}
                  className="glass-well mt-1.5 w-full rounded-xl px-3 py-2 font-mono text-sm text-white tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="max-delay" className="block text-[11px] font-medium text-slate-300">
                  Max Delay (s)
                </label>
                <input
                  id="max-delay"
                  type="number"
                  min={4}
                  max={120}
                  value={maxDelaySec}
                  onChange={(e) => setMaxDelaySec(Number(e.target.value))}
                  className="glass-well mt-1.5 w-full rounded-xl px-3 py-2 font-mono text-sm text-white tabular-nums focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="daily-limit" className="block text-[11px] font-medium text-slate-300">
                  Daily Cap
                </label>
                <input
                  id="daily-limit"
                  type="number"
                  min={5}
                  max={500}
                  value={dailyLimit}
                  onChange={(e) => setDailyLimit(Number(e.target.value))}
                  className="glass-well mt-1.5 w-full rounded-xl px-3 py-2 font-mono text-sm text-white tabular-nums focus:outline-none"
                />
              </div>
            </div>

            <div className="mt-3 flex items-center justify-between text-xs">
              <span className="font-mono text-slate-300 tabular-nums">
                Today: {health.safety.sentToday}/{health.safety.dailyLimit} sent · {health.safety.remainingToday} left
              </span>
              <button
                type="button"
                disabled={savingSafety}
                onClick={handleSaveSafety}
                className="text-xs font-semibold text-teal-300 hover:text-teal-200 whitespace-nowrap shrink-0"
              >
                {savingSafety ? 'Saving...' : 'Apply Limits'}
              </button>
            </div>
          </div>

          {/* Primary Dispatch Actions */}
          <div className="mt-6 space-y-2.5 border-t border-white/10 pt-4">
            <button
              type="button"
              disabled={pending.length === 0 || busyAction === 'dry_run'}
              onClick={handleDryRun}
              className="glass-btn-secondary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-semibold whitespace-nowrap"
            >
              <Eye className="h-4 w-4 text-teal-300" />
              <span>
                {busyAction === 'dry_run'
                  ? 'Building Dry-Run Preview...'
                  : `Run Dry-Run Preview (${pending.length} Pending)`}
              </span>
            </button>

            {health.dispatch.running ? (
              <button
                type="button"
                onClick={handleStopDispatch}
                className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-400/40 bg-rose-500/20 px-4 py-2.5 text-xs font-semibold text-rose-100 backdrop-blur-md hover:bg-rose-500/30 whitespace-nowrap"
              >
                <Square className="h-3.5 w-3.5 fill-current" />
                <span>
                  Pause Live Dispatch ({health.dispatch.processed}/{health.dispatch.total})
                </span>
              </button>
            ) : (
              <button
                type="button"
                disabled={!canStartLive || busyAction === 'dispatch'}
                onClick={handleStartLiveDispatch}
                className="glass-btn-primary flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs whitespace-nowrap"
              >
                <Play className="h-3.5 w-3.5 fill-current" />
                <span>
                  {dryRunRequired && !dryRunVerified
                    ? 'Complete Dry-Run Preview to Unlock Live Send'
                    : `Start Live Dispatch (${pending.length} Pending)`}
                </span>
              </button>
            )}
          </div>
        </section>
      </div>

      {/* Dry-Run Preview Verification Panel */}
      {dryRunPreview && (
        <section aria-labelledby="dry-run-heading" className="glass-panel rounded-3xl p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 id="dry-run-heading" className="text-base font-bold text-white">
                Dry-Run Preview Verified
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Inspect personalized messages, +91 normalized phones, media attachments, and human-like delay schedule before sending.
              </p>
            </div>
            <span className="font-mono text-xs text-teal-300 tabular-nums">
              {dryRunPreview.length} message(s) staged · Est. total{' '}
              {dryRunPreview[dryRunPreview.length - 1]?.cumulativeWaitSec ?? 0}s
            </span>
          </div>

          <div className="mt-4 overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="pb-2.5 pr-4 font-medium">Recipient</th>
                  <th className="pb-2.5 pr-4 font-medium">Rendered Message</th>
                  <th className="pb-2.5 pr-4 font-medium">Media</th>
                  <th className="pb-2.5 pr-4 text-right font-medium">Delay</th>
                  <th className="pb-2.5 text-right font-medium">Quota Check</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {dryRunPreview.map((row) => (
                  <tr key={row.jobId} className="hover:bg-white/[0.03]">
                    <td className="py-3 pr-4 align-top">
                      <div className="font-semibold text-white">{row.name}</div>
                      <div className="font-mono text-[11px] text-teal-300/85 tabular-nums">{row.phone}</div>
                    </td>
                    <td className="max-w-md py-3 pr-4 align-top text-slate-200">{row.renderedMessage}</td>
                    <td className="py-3 pr-4 align-top font-mono text-[11px] text-slate-300">
                      {row.mediaType !== 'none' ? row.mediaType.toUpperCase() : 'Text only'}
                    </td>
                    <td className="py-3 pr-4 text-right align-top font-mono text-teal-300 tabular-nums">
                      +{row.estimatedDelaySec}s
                    </td>
                    <td className="py-3 text-right align-top font-mono tabular-nums">
                      <span className={row.withinDailyLimit ? 'text-teal-300' : 'text-amber-300'}>
                        {row.withinDailyLimit ? 'Within cap' : 'Over daily cap'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* Queue / Sent / Failed Directory Table */}
      <section aria-labelledby="queue-table-heading" className="glass-panel rounded-3xl p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="queue-table-heading" className="text-lg font-bold text-white">
              File-Based Queue & Sent Archive
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Jobs move automatically from <code className="font-mono text-teal-300">queue/</code> to{' '}
              <code className="font-mono text-teal-300">sent/</code> on delivery and log to{' '}
              <code className="font-mono text-teal-300">logs/whatsapp_YYYY-MM-DD.jsonl</code>.
            </p>
          </div>

          <div className="glass-well flex items-center gap-1 rounded-2xl p-1">
            {(
              [
                { id: 'pending', label: `Pending (${pending.length})` },
                { id: 'sent', label: `Sent (${sent.length})` },
                { id: 'failed', label: `Failed (${failed.length})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setQueueTab(tab.id)}
                aria-pressed={queueTab === tab.id}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold tabular-nums transition-all whitespace-nowrap shrink-0 ${
                  queueTab === tab.id ? 'glass-tab-active' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {activeJobs.length === 0 ? (
          <div className="glass-well mt-5 rounded-2xl px-6 py-10 text-center">
            <p className="text-sm font-medium text-slate-200">
              No {queueTab} messages right now.
            </p>
            <p className="mt-1 text-xs text-slate-400">
              {queueTab === 'pending'
                ? 'Add a single contact, upload a CSV batch, or push a job from D:\\AI MANAGER.'
                : queueTab === 'sent'
                  ? 'Delivered messages will appear here once moved from queue/ to sent/.'
                  : 'Zero failed deliveries recorded.'}
            </p>
          </div>
        ) : (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-xs">
              <thead className="border-b border-white/10 text-slate-400">
                <tr>
                  <th className="pb-2.5 pr-4 font-medium">Contact & Company</th>
                  <th className="pb-2.5 pr-4 font-medium">Message</th>
                  <th className="pb-2.5 pr-4 font-medium">Media & Source</th>
                  <th className="pb-2.5 pr-4 font-medium">Status</th>
                  <th className="pb-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.07]">
                {activeJobs.map((job) => {
                  const preset = getCompanyPresetById(job.companyId);
                  const MediaBadgeIcon =
                    job.mediaType === 'pdf' ? FileText : job.mediaType === 'video' ? Film : ImageIcon;
                  return (
                    <tr key={job.id} className="hover:bg-white/[0.03]">
                      <td className="py-3.5 pr-4 align-top">
                        <div className="font-semibold text-white">{job.name}</div>
                        <div className="font-mono text-[11px] text-teal-300 tabular-nums">{job.phone}</div>
                        <div className="mt-0.5 text-[11px] text-slate-400">{preset.shortName}</div>
                      </td>
                      <td className="max-w-md py-3.5 pr-4 align-top">
                        <p className="line-clamp-3 leading-relaxed text-slate-200">{job.renderedMessage}</p>
                        {job.error && <p className="mt-1 text-[11px] text-rose-300">Error: {job.error}</p>}
                      </td>
                      <td className="py-3.5 pr-4 align-top text-slate-300">
                        {job.mediaType !== 'none' ? (
                          <div className="flex items-center gap-1.5 text-teal-200">
                            <MediaBadgeIcon className="h-3.5 w-3.5 shrink-0 text-teal-300" />
                            <span className="max-w-[160px] truncate">{job.mediaLabel || job.mediaType}</span>
                          </div>
                        ) : (
                          <span className="text-slate-400">Text only</span>
                        )}
                        <div className="mt-1 font-mono text-[10px] text-slate-400">
                          source: {job.source}
                          {job.simulatedDelaySec ? ` · ${job.simulatedDelaySec}s delay` : ''}
                        </div>
                      </td>
                      <td className="py-3.5 pr-4 align-top font-mono text-[11px] tabular-nums">
                        <span
                          className={
                            job.status === 'sent'
                              ? 'text-teal-300'
                              : job.status === 'failed'
                                ? 'text-rose-400'
                                : 'text-amber-300'
                          }
                        >
                          {job.status === 'sent'
                            ? 'Sent (sent/)'
                            : job.status === 'failed'
                              ? 'Failed'
                              : 'Pending (queue/)'}
                        </span>
                        {job.sentAt && (
                          <div className="mt-0.5 text-[10px] text-slate-400">
                            {new Date(job.sentAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </div>
                        )}
                      </td>
                      <td className="py-3.5 text-right align-top">
                        <div className="inline-flex items-center gap-1.5">
                          {job.status === 'failed' && (
                            <button
                              type="button"
                              onClick={() => handleRetryJob(job.id)}
                              aria-label={`Retry message to ${job.name}`}
                              className="glass-btn-secondary inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] whitespace-nowrap"
                            >
                              <RotateCcw className="h-3 w-3 text-teal-300" />
                              <span>Retry</span>
                            </button>
                          )}
                          {job.status !== 'sent' && (
                            <button
                              type="button"
                              onClick={() => handleDeleteJob(job.id)}
                              aria-label={`Delete queued message for ${job.name}`}
                              className="glass-btn-secondary inline-flex items-center justify-center rounded-xl p-1.5 text-rose-300 hover:border-rose-400/40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
