import { useState } from 'react';
import { ArrowRight, Check, Copy, FileText, Film, Image as ImageIcon, RefreshCw, Sparkles } from 'lucide-react';
import { COMPANY_PRESETS, getCompanyPresetById } from '../shared/presets';
import { countEmojis, countWords, interpolateMessage } from '../shared/automation';
import type { LanguageOption } from '../shared/types';
import { studioApi } from '../lib/api';

interface CampaignWriterViewProps {
  selectedCompanyId: string;
  onSelectCompany: (id: string) => void;
  geminiConfigured: boolean;
  geminiModel: string;
  onSendDraftToQueue: (payload: {
    companyId: string;
    message: string;
    mediaPath: string;
    mediaLabel: string;
  }) => void;
}

function renderWhatsAppFormattedText(text: string) {
  const parts = text.split(/(\*[^*]+\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith('*') && part.endsWith('*') && part.length > 2) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(1, -1)}
        </strong>
      );
    }
    return <span key={idx}>{part}</span>;
  });
}

const LANGUAGES: { value: LanguageOption; label: string; hint: string }[] = [
  { value: 'Bengali', label: 'Bengali', hint: 'Kolkata natural tone' },
  { value: 'English', label: 'English', hint: 'Crisp Indian business' },
  { value: 'Hindi', label: 'Hindi', hint: 'Warm conversational' },
];

export function CampaignWriterView({
  selectedCompanyId,
  onSelectCompany,
  geminiConfigured,
  geminiModel,
  onSendDraftToQueue,
}: CampaignWriterViewProps) {
  const activePreset = getCompanyPresetById(selectedCompanyId);
  const [language, setLanguage] = useState<LanguageOption>('Bengali');
  const [offerGoal, setOfferGoal] = useState<string>(activePreset.defaultOffer);
  const [previewName, setPreviewName] = useState<string>('Subrata Da');
  const [draftMessage, setDraftMessage] = useState<string>(
    'নমস্কার {name}, *Biswaz Interior & Home Plan* থেকে বলছি। এই সপ্তাহে আপনার স্বপ্নের বাড়ির 3D Front Elevation ও Vastu Floor Plan-এর জন্য ফ্রি কনসাল্টেশন স্লট খোলা আছে। বিস্তারিত জানতে "YES" লিখে রিপ্লাই করুন 🏡✨'
  );
  const [attachSampleMedia, setAttachSampleMedia] = useState<boolean>(true);
  const [generating, setGenerating] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);

  const handlePresetSwitch = (presetId: string) => {
    onSelectCompany(presetId);
    const next = getCompanyPresetById(presetId);
    setOfferGoal(next.defaultOffer);
    setError(null);
  };

  const handleGenerate = async () => {
    setGenerating(true);
    setError(null);
    try {
      const result = await studioApi.generateMessage({
        companyId: activePreset.id,
        language,
        offerGoal,
        recipientHint: previewName,
      });
      setDraftMessage(result.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate message.');
    } finally {
      setGenerating(false);
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(draftMessage);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard fallback
    }
  };

  const wordCount = countWords(draftMessage);
  const emojiCount = countEmojis(draftMessage);
  const hasPlaceholder = /\{name\}/i.test(draftMessage);
  const renderedPreview = interpolateMessage(draftMessage, previewName);

  const MediaIcon =
    activePreset.sampleMediaType === 'pdf'
      ? FileText
      : activePreset.sampleMediaType === 'video'
        ? Film
        : ImageIcon;

  return (
    <div className="space-y-6">
      {/* Airy Floating Brand Profile Strip */}
      <section aria-labelledby="presets-heading" className="space-y-3.5">
        <div className="flex flex-wrap items-baseline justify-between gap-2 px-1">
          <div>
            <h2 id="presets-heading" className="text-base font-bold text-white">
              Business Presets
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Select a pre-loaded brand profile to guide Gemini copywriting and inbox replies.
            </p>
          </div>
          <span className="font-mono text-xs text-teal-300/85 tabular-nums">
            {COMPANY_PRESETS.length} Pre-loaded Companies
          </span>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
          {COMPANY_PRESETS.map((preset) => {
            const isSelected = preset.id === activePreset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => handlePresetSwitch(preset.id)}
                aria-pressed={isSelected}
                className={`group rounded-2xl p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-300 ${
                  isSelected ? 'glass-active' : 'glass-tile'
                }`}
              >
                <div className="text-xs font-bold tracking-tight text-white">{preset.name}</div>
                <p className="mt-1.5 line-clamp-2 text-[11px] leading-snug text-slate-300/80">{preset.category}</p>
                <div className={`mt-2.5 text-[11px] ${isSelected ? 'text-teal-200' : 'text-sky-200/75'}`}>
                  {preset.location}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Main 2-Column Studio Grid: Writer Controls + Live Frosted WhatsApp Preview */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-stretch">
        {/* Left: AI Copywriter Controls */}
        <section aria-labelledby="writer-heading" className="glass-panel flex flex-col rounded-3xl p-6 lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 id="writer-heading" className="text-lg font-bold text-white">
                AI Message & Campaign Writer
              </h2>
              <p className="mt-0.5 text-xs text-slate-400">
                {activePreset.name} · Powered by {geminiModel} · &lt;65 words · max 2 emojis
              </p>
            </div>
            <span className="font-mono text-xs text-teal-300">
              {geminiConfigured ? 'Gemini Ready' : 'Configure GEMINI_API_KEY'}
            </span>
          </div>

          {/* Language Segmented Selector */}
          <div className="mt-5">
            <span className="block text-xs font-medium text-slate-200">Language & Tone</span>
            <div className="glass-well mt-2 grid grid-cols-3 gap-1.5 rounded-2xl p-1.5">
              {LANGUAGES.map((item) => {
                const active = language === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    onClick={() => setLanguage(item.value)}
                    aria-pressed={active}
                    className={`rounded-xl px-3 py-2 text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                      active ? 'glass-tab-active' : 'text-slate-300 hover:bg-white/[0.04] hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-1.5 text-[11px] text-slate-400">
              {LANGUAGES.find((l) => l.value === language)?.hint}
            </p>
          </div>

          {/* Target Offer / Goal */}
          <div className="mt-4">
            <label htmlFor="offer-goal-input" className="block text-xs font-medium text-slate-200">
              Target Offer or Campaign Goal
            </label>
            <textarea
              id="offer-goal-input"
              rows={3}
              value={offerGoal}
              onChange={(e) => setOfferGoal(e.target.value)}
              placeholder="Describe the offer, launch, or follow-up goal..."
              className="glass-well mt-2 w-full rounded-2xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
          </div>

          {/* Recipient Placeholder Test Name + Generate Button */}
          <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label htmlFor="preview-name-input" className="block text-xs font-medium text-slate-200">
                Test Recipient Name for <code className="font-mono text-teal-300">{'{name}'}</code>
              </label>
              <input
                id="preview-name-input"
                type="text"
                value={previewName}
                onChange={(e) => setPreviewName(e.target.value)}
                placeholder="e.g. Subrata Da"
                className="glass-well mt-2 w-full rounded-xl px-3.5 py-2.5 text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={handleGenerate}
              disabled={generating}
              className="glass-btn-primary inline-flex h-[42px] items-center justify-center gap-2 rounded-xl px-5 text-sm whitespace-nowrap shrink-0"
            >
              {generating ? (
                <>
                  <RefreshCw className="h-4 w-4 animate-spin" />
                  <span>Generating...</span>
                </>
              ) : (
                <>
                  <Sparkles className="h-4 w-4" />
                  <span>Generate with Gemini</span>
                </>
              )}
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-4 rounded-2xl border border-rose-400/35 bg-rose-500/10 px-4 py-3 text-xs text-rose-200 backdrop-blur-md"
            >
              {error}
            </div>
          )}

          {/* Editable Generated Template */}
          <div className="mt-5 flex-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="draft-template-textarea" className="text-xs font-medium text-slate-200">
                Campaign Template (Editable)
              </label>
              <div className="flex items-center gap-2 font-mono text-[11px] tabular-nums">
                <span className={wordCount <= 65 ? 'text-teal-300' : 'text-amber-300'}>
                  {wordCount}/65 words
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className={emojiCount <= 2 ? 'text-teal-300' : 'text-amber-300'}>
                  {emojiCount}/2 emojis
                </span>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span className={hasPlaceholder ? 'text-teal-300' : 'text-amber-300'}>
                  {hasPlaceholder ? '{name} ready' : 'Add {name}'}
                </span>
              </div>
            </div>

            <textarea
              id="draft-template-textarea"
              rows={5}
              value={draftMessage}
              onChange={(e) => setDraftMessage(e.target.value)}
              className="glass-well mt-2 w-full rounded-2xl px-3.5 py-3 text-sm leading-relaxed text-slate-100 focus:outline-none"
            />
          </div>

          {/* Actions Row */}
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-4">
            <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-300">
              <input
                type="checkbox"
                checked={attachSampleMedia}
                onChange={(e) => setAttachSampleMedia(e.target.checked)}
                className="h-4 w-4 rounded border-white/25 bg-slate-900 accent-teal-400"
              />
              <span>Include preset media ({activePreset.sampleMediaLabel})</span>
            </label>

            <div className="flex items-center gap-2.5">
              <button
                type="button"
                onClick={handleCopy}
                className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-teal-300" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy Text'}</span>
              </button>

              <button
                type="button"
                disabled={!draftMessage.trim()}
                onClick={() =>
                  onSendDraftToQueue({
                    companyId: activePreset.id,
                    message: draftMessage,
                    mediaPath: attachSampleMedia ? activePreset.sampleMediaPath : '',
                    mediaLabel: attachSampleMedia ? activePreset.sampleMediaLabel : '',
                  })
                }
                className="glass-btn-primary inline-flex items-center gap-2 rounded-xl px-4 py-2 text-xs whitespace-nowrap shrink-0"
              >
                <span>Use in Queue Sender</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        </section>

        {/* Right: Live Frosted WhatsApp Recipient Preview */}
        <section aria-labelledby="preview-heading" className="glass-panel flex flex-col rounded-3xl p-6 lg:col-span-5">
          <div>
            <h2 id="preview-heading" className="text-lg font-bold text-white">
              Live WhatsApp Preview
            </h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Rendered preview as seen by {previewName.trim() || 'Recipient'}
            </p>
          </div>

          <div className="glass-well mt-5 flex flex-1 flex-col justify-between rounded-2xl p-4">
            {/* Simulated WhatsApp Chat Header */}
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div>
                <div className="text-sm font-semibold text-white">{activePreset.shortName}</div>
                <div className="text-[11px] text-teal-200/80">{activePreset.location}</div>
              </div>
              <span className="font-mono text-[11px] text-slate-400">WhatsApp Business</span>
            </div>

            {/* Outgoing Frosted Glass Message Bubble */}
            <div className="my-5 flex justify-end">
              <div className="glass-bubble-out max-w-[92%] rounded-2xl rounded-tr-sm p-3.5">
                {attachSampleMedia && (
                  <div className="mb-2.5 flex items-center gap-2.5 rounded-xl border border-white/10 bg-slate-950/45 px-3 py-2.5 text-xs text-teal-50">
                    <MediaIcon className="h-4 w-4 shrink-0 text-teal-300" />
                    <div className="min-w-0">
                      <div className="truncate font-medium">{activePreset.sampleMediaLabel}</div>
                      <div className="font-mono text-[10px] uppercase text-teal-200/75">
                        {activePreset.sampleMediaType} attachment
                      </div>
                    </div>
                  </div>
                )}

                <p className="whitespace-pre-wrap text-[13.5px] leading-relaxed text-slate-50">
                  {renderedPreview
                    ? renderWhatsAppFormattedText(renderedPreview)
                    : 'Your campaign message will preview here.'}
                </p>

                <div className="mt-2 flex items-center justify-end gap-1 font-mono text-[10px] text-teal-200/80 tabular-nums">
                  <span>10:42 AM</span>
                  <span aria-hidden="true">✓✓</span>
                </div>
              </div>
            </div>

            {/* Brand Services Context Footer */}
            <div className="border-t border-white/10 pt-3.5">
              <div className="text-[11px] font-medium text-slate-400">Active Brand Services Context</div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-200">
                {activePreset.services.join(' · ')}
              </p>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
