import { useCallback, useEffect, useState } from 'react';
import {
  BookOpen,
  Building2,
  Check,
  Package,
  Plus,
  QrCode,
  RefreshCw,
  Save,
  Send,
  Sparkles,
  Trash2,
  UserCheck,
  Zap,
} from 'lucide-react';
import { COMPANY_PRESETS, getCompanyPresetById } from '../shared/presets';
import type { CompanyKnowledgeBase, HealthResponse, LanguageOption, ReplyLanguageOption } from '../shared/types';
import { studioApi } from '../lib/api';

interface KnowledgeBaseViewProps {
  selectedCompanyId: string;
  onSelectCompany: (companyId: string) => void;
  geminiConfigured: boolean;
  geminiModel: string;
  whatsappSessions: HealthResponse['whatsappSessions'];
  onOpenWhatsAppAccounts: (companyId: string, autoStartQr?: boolean) => void;
  activeWatcherCompanyId: string;
  watcherAutoReplyOn: boolean;
  onActivateBrainForAutoReply: (companyId: string) => Promise<void>;
  onRefreshHealth: () => Promise<void>;
}

const SAMPLE_BRIEFS: Record<string, string> = {
  'biswaz-interior':
    'আমাদের ২টো সার্ভিস যোগ করো: ১) 3D Duplex Elevation Design — ₹9,500 থেকে শুরু, 3 দিন ডেলিভারি। ২) Full Modular Kitchen — ₹1,20,000 থেকে শুরু, 10 বছর ওয়ারেন্টি। আর যদি কোনো কাস্টমার বলে "খুব দাম বেশি" বা "ডিসকাউন্ট দিন", তাহলে নম্রভাবে বলবে প্রথম 2D লেআউট ফ্রি আছে আর সাইট ভিজিট করে বাজেট অনুযায়ী প্ল্যান বানিয়ে দেব।',
  'super-marble-karimpur':
    'আমাদের নতুন প্রোডাক্ট যোগ করো: ১) GVT 4x2 Glossy Floor Tiles — ₹48/sq ft থেকে। ২) Bathroom Wall Tile Combo — ₹32/sq ft। যে কাস্টমার হোম ডেলিভারি বা ট্রান্সপোর্ট চার্জ জানতে চাইবে তাকে বলবে করিমপুর ও আশেপাশে ২৫ কিমির মধ্যে অর্ডার ₹25,000-এর বেশি হলে ফ্রি ডেলিভারি আছে।',
  'hs-fit-club':
    'নতুন সার্ভিস যোগ করো: Personal Weight Loss Coaching — ₹2,499/মাস (ডায়েট চার্ট + ডেডিকেটেড ট্রেইনার)। যদি মেয়েদের ব্যাচ বা লেডিস টাইমিং জানতে চায় তাহলে বলবে সকাল 9টা থেকে 11টা এবং বিকেল 4টে থেকে 6টা আলাদা কমফোর্টেবল স্লট আছে।',
  'biswaz-growth-academy':
    'নতুন সার্ভিস যোগ করো: Done-For-You WhatsApp Auto-Reply Bot Setup — ₹14,999 ওয়ান-টাইম, 5 দিনে লাইভ। যে কাস্টমার জানতে চাইবে কোডিং জানতে হবে কি না, তাকে বলবে কোনো কোডিং লাগবে না, আমরা পুরো সেটআপ ও ট্রেনিং বাংলায় করিয়ে দেব।',
  'jobwala-eit':
    'নতুন ভ্যাকেন্সি যোগ করো: Qatar AC Technician & Electrician — বেতন 2,000–2,400 QAR + ফ্রি থাকা। যে কাস্টমার পাসপোর্ট বা এজেন্ট ফি নিয়ে সন্দেহ করবে তাকে বলবে আমাদের অফিসিয়াল ভেরিফায়েড অফার লেটার ও ডকুমেন্ট চেক করে তবেই প্রসেস শুরু করা হয়।',
};

const SAMPLE_QUESTIONS: Record<string, string> = {
  'biswaz-interior': 'দাদা 1200 sq ft ডুপ্লেক্স বাড়ির 3D প্ল্যান আর ইন্টিরিয়র করতে কত খরচ পড়বে?',
  'super-marble-karimpur': 'Italian marble আর 4x2 glossy floor tiles-এর রেট কত থেকে শুরু? ডেলিভারি হবে?',
  'hs-fit-club': 'দাদা ফ্যাট লস আর পার্সোনাল ট্রেনিং-এর মান্থলি ফি কত? ফ্রি ট্রায়াল পাবো?',
  'biswaz-growth-academy': 'আমার বিজনেসের জন্য WhatsApp auto-reply আর AI agent বানাতে কত টাকা লাগবে?',
  'jobwala-eit': 'Dubai বা Qatar-এ AC technician-এর কাজের জন্য কত স্যালারি আর কী কী ডকুমেন্ট লাগবে?',
};

export function KnowledgeBaseView({
  selectedCompanyId,
  onSelectCompany,
  geminiConfigured,
  geminiModel,
  whatsappSessions,
  onOpenWhatsAppAccounts,
  activeWatcherCompanyId,
  watcherAutoReplyOn,
  onActivateBrainForAutoReply,
  onRefreshHealth,
}: KnowledgeBaseViewProps) {
  const [activatingBrain, setActivatingBrain] = useState<boolean>(false);
  const [knowledge, setKnowledge] = useState<CompanyKnowledgeBase | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Business notes state
  const [businessNotes, setBusinessNotes] = useState<string>('');
  const [savingNotes, setSavingNotes] = useState<boolean>(false);

  // AI Playbook Generator state
  const [ownerBrief, setOwnerBrief] = useState<string>('');
  const [briefLanguage, setBriefLanguage] = useState<LanguageOption>('Bengali');
  const [generatingPlaybook, setGeneratingPlaybook] = useState<boolean>(false);

  // Add Product / Service form state
  const [showCatalogForm, setShowCatalogForm] = useState<boolean>(false);
  const [catKind, setCatKind] = useState<'product' | 'service'>('service');
  const [catName, setCatName] = useState<string>('');
  const [catPrice, setCatPrice] = useState<string>('');
  const [catDetails, setCatDetails] = useState<string>('');
  const [catKeywords, setCatKeywords] = useState<string>('');
  const [addingCatalog, setAddingCatalog] = useState<boolean>(false);

  // Add Customer-Type Rule form state
  const [showRuleForm, setShowRuleForm] = useState<boolean>(false);
  const [ruleCustomerType, setRuleCustomerType] = useState<string>('');
  const [ruleKeywords, setRuleKeywords] = useState<string>('');
  const [ruleInstruction, setRuleInstruction] = useState<string>('');
  const [ruleTemplate, setRuleTemplate] = useState<string>('');
  const [ruleLanguage, setRuleLanguage] = useState<LanguageOption>('Bengali');
  const [addingRule, setAddingRule] = useState<boolean>(false);

  // Live Auto-Reply Tester state
  const [testCustomerName, setTestCustomerName] = useState<string>('Subhajit Das');
  const [testQuestion, setTestQuestion] = useState<string>('');
  const [testLanguage, setTestLanguage] = useState<ReplyLanguageOption>('Auto');
  const [testingReply, setTestingReply] = useState<boolean>(false);
  const [testResult, setTestResult] = useState<{
    reply: string;
    model: string;
    detectedLanguage?: LanguageOption;
    matchedRuleTitle?: string;
    matchedCatalogItems: string[];
  } | null>(null);

  const activeCompany = getCompanyPresetById(selectedCompanyId);

  const loadKnowledge = useCallback(async (companyId: string) => {
    setLoading(true);
    setFeedback(null);
    setTestResult(null);
    try {
      const res = await studioApi.getKnowledge(companyId);
      setKnowledge(res.knowledge);
      setBusinessNotes(res.knowledge.businessNotes);
      setTestQuestion(SAMPLE_QUESTIONS[companyId] ?? SAMPLE_QUESTIONS['biswaz-interior']);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to load company knowledge base.',
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadKnowledge(selectedCompanyId);
  }, [selectedCompanyId, loadKnowledge]);

  const handleSaveNotes = async () => {
    setSavingNotes(true);
    setFeedback(null);
    try {
      const res = await studioApi.saveBusinessNotes(selectedCompanyId, businessNotes);
      setKnowledge(res.knowledge);
      setFeedback({ type: 'success', text: `Saved business notes & policies for ${activeCompany.shortName}.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Failed to save notes.' });
    } finally {
      setSavingNotes(false);
    }
  };

  const handleGeneratePlaybook = async () => {
    if (!ownerBrief.trim()) return;
    setGeneratingPlaybook(true);
    setFeedback(null);
    try {
      const res = await studioApi.generateKnowledgePlaybook(selectedCompanyId, {
        ownerBrief: ownerBrief.trim(),
        language: briefLanguage,
      });
      setKnowledge(res.knowledge);
      setOwnerBrief('');
      setFeedback({
        type: 'success',
        text: `Gemini (${res.model}) created ${res.addedCatalog} product/service item(s) and ${res.addedRules} customer auto-reply rule(s) — and activated 24/7 Auto-Reply for ${activeCompany.shortName}.`,
      });
      await onRefreshHealth();
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed to generate products & auto-reply rules.',
      });
    } finally {
      setGeneratingPlaybook(false);
    }
  };

  const handleAddCatalog = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!catName.trim() || !catDetails.trim()) return;
    setAddingCatalog(true);
    setFeedback(null);
    try {
      const res = await studioApi.addCatalogItem(selectedCompanyId, {
        kind: catKind,
        name: catName.trim(),
        priceRange: catPrice.trim(),
        details: catDetails.trim(),
        keywords: catKeywords.trim(),
      });
      setKnowledge(res.knowledge);
      setCatName('');
      setCatPrice('');
      setCatDetails('');
      setCatKeywords('');
      setShowCatalogForm(false);
      setFeedback({ type: 'success', text: `Added ${res.item.kind} "${res.item.name}" to catalog.` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not add item.' });
    } finally {
      setAddingCatalog(false);
    }
  };

  const handleDeleteCatalog = async (itemId: string) => {
    setFeedback(null);
    try {
      const res = await studioApi.deleteCatalogItem(selectedCompanyId, itemId);
      setKnowledge(res.knowledge);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not delete item.' });
    }
  };

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleCustomerType.trim() || !ruleInstruction.trim()) return;
    setAddingRule(true);
    setFeedback(null);
    try {
      const res = await studioApi.addAutoReplyRule(selectedCompanyId, {
        customerType: ruleCustomerType.trim(),
        triggerKeywords: ruleKeywords.trim(),
        instruction: ruleInstruction.trim(),
        replyTemplate: ruleTemplate.trim(),
        language: ruleLanguage,
        priority: 10,
      });
      setKnowledge(res.knowledge);
      setRuleCustomerType('');
      setRuleKeywords('');
      setRuleInstruction('');
      setRuleTemplate('');
      setShowRuleForm(false);
      setFeedback({ type: 'success', text: `Saved customer auto-reply rule "${res.rule.customerType}".` });
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not add rule.' });
    } finally {
      setAddingRule(false);
    }
  };

  const handleToggleRule = async (ruleId: string, active: boolean) => {
    try {
      const res = await studioApi.toggleAutoReplyRule(selectedCompanyId, ruleId, active);
      setKnowledge(res.knowledge);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not update rule.' });
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    try {
      const res = await studioApi.deleteAutoReplyRule(selectedCompanyId, ruleId);
      setKnowledge(res.knowledge);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Could not delete rule.' });
    }
  };

  const handleTestGroundedReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!testQuestion.trim()) return;
    setTestingReply(true);
    setFeedback(null);
    try {
      const res = await studioApi.testGroundedReply({
        companyId: selectedCompanyId,
        language: testLanguage,
        customerName: testCustomerName.trim() || 'Client',
        incomingText: testQuestion.trim(),
      });
      setTestResult(res);
    } catch (err) {
      setFeedback({ type: 'error', text: err instanceof Error ? err.message : 'Test auto-reply failed.' });
    } finally {
      setTestingReply(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Floating Company Brain Selector Strip */}
      <section aria-label="Select business for Auto-Reply Brain" className="space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3 px-1">
          <div>
            <h2 className="text-lg font-bold text-white">Auto-Reply Brain — Products, Services & Customer Rules</h2>
            <p className="mt-0.5 text-xs text-slate-400">
              Define your products, prices, services, and customer-type rules once — live WhatsApp auto-replies will answer every customer accurately.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <div className="font-mono text-xs text-teal-300/90 tabular-nums">
              {knowledge ? `${knowledge.catalog.length} Products/Services · ${knowledge.rules.filter((r) => r.active).length} Active Rules` : 'Loading...'}
            </div>
            {whatsappSessions?.[selectedCompanyId]?.status === 'connected' ? (
              <button
                type="button"
                onClick={() => onOpenWhatsAppAccounts(selectedCompanyId, false)}
                className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-teal-100 whitespace-nowrap shrink-0"
              >
                <span aria-hidden="true" className="h-2 w-2 rounded-full bg-teal-300" />
                <span>{whatsappSessions[selectedCompanyId].connectedPhone || 'WhatsApp Linked'}</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onOpenWhatsAppAccounts(selectedCompanyId, true)}
                className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-teal-100 whitespace-nowrap shrink-0"
              >
                <QrCode className="h-3.5 w-3.5 text-teal-300" />
                <span>Connect {activeCompany.shortName} WhatsApp</span>
              </button>
            )}
            {watcherAutoReplyOn && activeWatcherCompanyId === selectedCompanyId ? (
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-teal-300 whitespace-nowrap">
                <Zap className="h-3.5 w-3.5 text-teal-300" />
                <span>24/7 Auto-Reply Active</span>
              </span>
            ) : (
              <button
                type="button"
                disabled={activatingBrain}
                onClick={async () => {
                  setActivatingBrain(true);
                  try {
                    await onActivateBrainForAutoReply(selectedCompanyId);
                    setFeedback({
                      type: 'success',
                      text: `24/7 WhatsApp Auto-Reply is now LIVE using ${activeCompany.shortName} Brain!`,
                    });
                  } finally {
                    setActivatingBrain(false);
                  }
                }}
                className="glass-btn-primary inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs whitespace-nowrap shrink-0"
              >
                <Zap className="h-3.5 w-3.5" />
                <span>{activatingBrain ? 'Activating...' : 'Activate 24/7 Auto-Reply'}</span>
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {COMPANY_PRESETS.map((preset) => {
            const active = preset.id === selectedCompanyId;
            const session = whatsappSessions?.[preset.id];
            const isLinked = session?.status === 'connected';
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onSelectCompany(preset.id)}
                aria-pressed={active}
                className={`rounded-2xl p-3.5 text-left transition-all ${
                  active ? 'glass-active' : 'glass-tile'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-2">
                    <Building2 className={`h-3.5 w-3.5 shrink-0 ${active ? 'text-teal-300' : 'text-slate-400'}`} />
                    <span className="truncate text-xs font-bold text-white">{preset.shortName}</span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isLinked
                        ? 'bg-teal-400'
                        : session?.status === 'qr_pending'
                          ? 'bg-amber-400'
                          : 'bg-slate-600'
                    }`}
                  />
                </div>
                <p className="mt-1 truncate text-[11px] text-slate-300/80">{preset.category}</p>
                <p
                  className={`mt-1 truncate font-mono text-[10px] tabular-nums ${
                    isLinked ? 'text-teal-300' : 'text-slate-400'
                  }`}
                >
                  {isLinked ? session.connectedPhone || 'WhatsApp Linked' : 'No WhatsApp linked'}
                </p>
              </button>
            );
          })}
        </div>
      </section>

      {feedback && (
        <div
          role={feedback.type === 'error' ? 'alert' : 'status'}
          className={`rounded-2xl border px-4 py-3 text-xs backdrop-blur-md ${
            feedback.type === 'error'
              ? 'border-rose-400/35 bg-rose-500/10 text-rose-200'
              : 'border-teal-400/35 bg-teal-500/10 text-teal-100'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Hero Section 1: AI Auto-Reply Playbook Generator */}
      <section aria-label="AI Auto-Reply Playbook Generator" className="glass-panel rounded-3xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="max-w-2xl">
            <div className="flex items-center gap-2 text-teal-300">
              <Sparkles className="h-4 w-4" />
              <h3 className="text-base font-bold text-white">
                AI Answer Builder — Tell Me Your Products & Customer Types
              </h3>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
              Write in plain Bengali, English, or Hindi about your products, services, prices, and which customer should get which answer. Gemini ({geminiModel}) will automatically structure your catalog and ready-made auto-reply answers.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label htmlFor="playbook-lang" className="text-xs text-slate-300">
              Reply Language
            </label>
            <select
              id="playbook-lang"
              value={briefLanguage}
              onChange={(e) => setBriefLanguage(e.target.value as LanguageOption)}
              className="glass-well rounded-xl px-3 py-1.5 text-xs text-white focus:outline-none"
            >
              <option value="Bengali" className="bg-[#0b1322] text-slate-100">Bengali</option>
              <option value="English" className="bg-[#0b1322] text-slate-100">English</option>
              <option value="Hindi" className="bg-[#0b1322] text-slate-100">Hindi</option>
            </select>
          </div>
        </div>

        <div className="mt-4">
          <label htmlFor="owner-brief-input" className="sr-only">
            Describe your products, services, and customer auto-reply instructions
          </label>
          <textarea
            id="owner-brief-input"
            rows={4}
            maxLength={3000}
            value={ownerBrief}
            onChange={(e) => setOwnerBrief(e.target.value)}
            placeholder="উদাহরণ: আমাদের ৩টি সার্ভিস আছে— 3D Home Plan (₹8,000), Interior Design (₹1,500/sq ft)। যদি কোনো কাস্টমার ডিসকাউন্ট চায় বা দাম বেশি বলে, তাহলে তাকে ফ্রি কনসাল্টেশন আর সাইট ভিজিটের অফার দেবে..."
            className="glass-well w-full rounded-2xl px-4 py-3 text-sm leading-relaxed text-white placeholder:text-slate-500 focus:outline-none"
          />
        </div>

        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-3">
          <button
            type="button"
            onClick={() => setOwnerBrief(SAMPLE_BRIEFS[selectedCompanyId] ?? SAMPLE_BRIEFS['biswaz-interior'])}
            className="text-xs font-medium text-teal-300 underline decoration-teal-400/40 underline-offset-4 hover:text-teal-200"
          >
            Load sample brief for {activeCompany.shortName}
          </button>

          <button
            type="button"
            disabled={!ownerBrief.trim() || generatingPlaybook || !geminiConfigured}
            onClick={() => void handleGeneratePlaybook()}
            className="glass-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs whitespace-nowrap shrink-0"
          >
            {generatingPlaybook ? (
              <RefreshCw className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            <span>{generatingPlaybook ? 'Generating Products & Answers...' : 'Generate Products & Auto-Reply Answers'}</span>
          </button>
        </div>
      </section>

      {loading || !knowledge ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <div className="glass-panel h-80 animate-pulse rounded-3xl lg:col-span-6" />
          <div className="glass-panel h-80 animate-pulse rounded-3xl lg:col-span-6" />
        </div>
      ) : (
        <>
          {/* Two-Column Workspace: Products & Services Catalog + Customer-Type Auto-Reply Rules */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Left Column: Products & Services Catalog */}
            <section aria-label="Products and Services Catalog" className="glass-panel rounded-3xl p-5 sm:p-6 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                <div className="flex items-center gap-2">
                  <Package className="h-4 w-4 text-teal-300" />
                  <h3 className="text-sm font-bold text-white">
                    Products & Services ({knowledge.catalog.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowCatalogForm((prev) => !prev)}
                  className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5 text-teal-300" />
                  <span>{showCatalogForm ? 'Close Form' : 'Add Product / Service'}</span>
                </button>
              </div>

              {showCatalogForm && (
                <form onSubmit={handleAddCatalog} className="glass-well mt-4 space-y-3 rounded-2xl p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div>
                      <label htmlFor="cat-kind" className="block text-[11px] text-slate-300">Type</label>
                      <select
                        id="cat-kind"
                        value={catKind}
                        onChange={(e) => setCatKind(e.target.value as 'product' | 'service')}
                        className="glass-well mt-1 w-full rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none"
                      >
                        <option value="service" className="bg-[#0b1322] text-slate-100">Service</option>
                        <option value="product" className="bg-[#0b1322] text-slate-100">Product</option>
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label htmlFor="cat-name" className="block text-[11px] text-slate-300">Product / Service Name</label>
                      <input
                        id="cat-name"
                        type="text"
                        required
                        value={catName}
                        onChange={(e) => setCatName(e.target.value)}
                        placeholder="e.g. 3D Duplex Elevation Design"
                        className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label htmlFor="cat-price" className="block text-[11px] text-slate-300">Price / Rate Range</label>
                      <input
                        id="cat-price"
                        type="text"
                        value={catPrice}
                        onChange={(e) => setCatPrice(e.target.value)}
                        placeholder="e.g. ₹8,500 – ₹15,000"
                        className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="cat-keywords" className="block text-[11px] text-slate-300">Customer Keywords (comma separated)</label>
                      <input
                        id="cat-keywords"
                        type="text"
                        value={catKeywords}
                        onChange={(e) => setCatKeywords(e.target.value)}
                        placeholder="3d, plan, duplex, design, নকশা"
                        className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="cat-details" className="block text-[11px] text-slate-300">Details & What AI Should Explain</label>
                    <textarea
                      id="cat-details"
                      rows={2}
                      required
                      value={catDetails}
                      onChange={(e) => setCatDetails(e.target.value)}
                      placeholder="Delivery time, warranty, what is included..."
                      className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={addingCatalog}
                      className="glass-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{addingCatalog ? 'Saving...' : 'Save to Catalog'}</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="mt-4 space-y-3">
                {knowledge.catalog.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    No products or services added yet. Use the AI Answer Builder above or add one manually.
                  </p>
                ) : (
                  knowledge.catalog.map((item) => (
                    <div
                      key={item.id}
                      className="glass-tile rounded-2xl p-4"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-sm font-bold text-white">{item.name}</span>
                            <span className="font-mono text-[11px] uppercase tracking-wider text-sky-300/85">
                              · {item.kind}
                            </span>
                          </div>
                          {item.priceRange && (
                            <div className="mt-0.5 font-mono text-xs font-semibold text-teal-300 tabular-nums">
                              {item.priceRange}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          aria-label={`Delete ${item.name}`}
                          onClick={() => void handleDeleteCatalog(item.id)}
                          className="rounded-xl p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-200">{item.details}</p>

                      {item.keywords.length > 0 && (
                        <div className="mt-2 font-mono text-[11px] text-slate-400">
                          Keywords: {item.keywords.join(', ')}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>

            {/* Right Column: Customer-Type Auto-Reply Rules */}
            <section aria-label="Customer-Type Auto-Reply Rules" className="glass-panel rounded-3xl p-5 sm:p-6 lg:col-span-6">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3.5">
                <div className="flex items-center gap-2">
                  <UserCheck className="h-4 w-4 text-teal-300" />
                  <h3 className="text-sm font-bold text-white">
                    Customer-Type Auto-Reply Rules ({knowledge.rules.length})
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setShowRuleForm((prev) => !prev)}
                  className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5 text-teal-300" />
                  <span>{showRuleForm ? 'Close Form' : 'Add Customer Rule'}</span>
                </button>
              </div>

              {showRuleForm && (
                <form onSubmit={handleAddRule} className="glass-well mt-4 space-y-3 rounded-2xl p-4">
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                    <div className="sm:col-span-2">
                      <label htmlFor="rule-type" className="block text-[11px] text-slate-300">Customer Type / Scenario</label>
                      <input
                        id="rule-type"
                        type="text"
                        required
                        value={ruleCustomerType}
                        onChange={(e) => setRuleCustomerType(e.target.value)}
                        placeholder="e.g. Price & Discount Negotiation Lead"
                        className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                      />
                    </div>
                    <div>
                      <label htmlFor="rule-lang" className="block text-[11px] text-slate-300">Language</label>
                      <select
                        id="rule-lang"
                        value={ruleLanguage}
                        onChange={(e) => setRuleLanguage(e.target.value as LanguageOption)}
                        className="glass-well mt-1 w-full rounded-xl px-2.5 py-2 text-xs text-white focus:outline-none"
                      >
                        <option value="Bengali" className="bg-[#0b1322] text-slate-100">Bengali</option>
                        <option value="English" className="bg-[#0b1322] text-slate-100">English</option>
                        <option value="Hindi" className="bg-[#0b1322] text-slate-100">Hindi</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label htmlFor="rule-keywords" className="block text-[11px] text-slate-300">
                      Trigger Keywords (when customer says these words)
                    </label>
                    <input
                      id="rule-keywords"
                      type="text"
                      value={ruleKeywords}
                      onChange={(e) => setRuleKeywords(e.target.value)}
                      placeholder="discount, kom, dam beshi, budget, দাম বেশি"
                      className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="rule-instruction" className="block text-[11px] text-slate-300">
                      How AI Should Answer This Customer
                    </label>
                    <textarea
                      id="rule-instruction"
                      rows={2}
                      required
                      value={ruleInstruction}
                      onChange={(e) => setRuleInstruction(e.target.value)}
                      placeholder="Explain value politely, offer free consultation or site visit..."
                      className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                  </div>

                  <div>
                    <label htmlFor="rule-template" className="block text-[11px] text-slate-300">
                      Ready-Made Answer Template (Optional)
                    </label>
                    <textarea
                      id="rule-template"
                      rows={2}
                      value={ruleTemplate}
                      onChange={(e) => setRuleTemplate(e.target.value)}
                      placeholder="নমস্কার দাদা, বাজেট অনুযায়ী আমাদের কাস্টম প্যাকেজ আছে..."
                      className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                  </div>

                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={addingRule}
                      className="glass-btn-primary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" />
                      <span>{addingRule ? 'Saving...' : 'Save Customer Rule'}</span>
                    </button>
                  </div>
                </form>
              )}

              <div className="mt-4 space-y-3">
                {knowledge.rules.length === 0 ? (
                  <p className="py-8 text-center text-xs text-slate-400">
                    No customer rules configured yet. Use the AI Answer Builder above to generate rules automatically.
                  </p>
                ) : (
                  knowledge.rules.map((rule) => (
                    <div
                      key={rule.id}
                      className={`glass-tile rounded-2xl p-4 transition-opacity ${rule.active ? '' : 'opacity-55'}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-sm font-bold text-white">{rule.customerType}</span>
                            <span className="font-mono text-[11px] text-sky-300/85">
                              · {rule.language}
                            </span>
                          </div>
                          {rule.triggerKeywords.length > 0 && (
                            <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                              Triggers: {rule.triggerKeywords.join(', ')}
                            </div>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          <button
                            type="button"
                            role="switch"
                            aria-checked={rule.active}
                            onClick={() => void handleToggleRule(rule.id, !rule.active)}
                            className={`rounded-xl px-2.5 py-1 text-[11px] font-semibold transition-all whitespace-nowrap ${
                              rule.active
                                ? 'glass-active text-teal-200'
                                : 'glass-well text-slate-400'
                            }`}
                          >
                            {rule.active ? 'ON' : 'OFF'}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete rule ${rule.customerType}`}
                            onClick={() => void handleDeleteRule(rule.id)}
                            className="rounded-xl p-1.5 text-slate-400 hover:bg-rose-500/15 hover:text-rose-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-200">{rule.instruction}</p>

                      {rule.replyTemplate && (
                        <div className="glass-well mt-2.5 rounded-xl px-3 py-2 text-xs leading-relaxed text-slate-100">
                          <span className="font-mono text-[10px] uppercase tracking-wider text-teal-300">
                            Prepared Answer:{' '}
                          </span>
                          {rule.replyTemplate}
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </section>
          </div>

          {/* Bottom Split: Business Policies/Notes + Live Auto-Reply Answer Tester */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12 items-start">
            {/* Business Policies & Store Info */}
            <section aria-label="Business Notes and Policies" className="glass-panel rounded-3xl p-5 sm:p-6 lg:col-span-5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <BookOpen className="h-4 w-4 text-teal-300" />
                  <h3 className="text-sm font-bold text-white">Business Info & Policies</h3>
                </div>
                <span className="font-mono text-[11px] text-slate-400">{activeCompany.shortName}</span>
              </div>
              <p className="mt-1 text-xs text-slate-400">
                Office hours, address, payment terms, visit charges, or warranty promises included in every auto-reply.
              </p>

              <label htmlFor="business-notes-textarea" className="sr-only">
                Business notes and policies
              </label>
              <textarea
                id="business-notes-textarea"
                rows={4}
                maxLength={2000}
                value={businessNotes}
                onChange={(e) => setBusinessNotes(e.target.value)}
                className="glass-well mt-3 w-full rounded-2xl px-3.5 py-3 text-xs leading-relaxed text-white focus:outline-none"
              />

              <div className="mt-3 flex justify-end">
                <button
                  type="button"
                  disabled={savingNotes}
                  onClick={() => void handleSaveNotes()}
                  className="glass-btn-secondary inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold whitespace-nowrap"
                >
                  <Save className="h-3.5 w-3.5 text-teal-300" />
                  <span>{savingNotes ? 'Saving...' : 'Save Business Notes'}</span>
                </button>
              </div>
            </section>

            {/* Live Auto-Reply Answer Tester */}
            <section aria-label="Live Auto-Reply Answer Tester" className="glass-panel rounded-3xl p-5 sm:p-6 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-white">Test Customer Auto-Reply Answer Live</h3>
                  <p className="mt-0.5 text-xs text-slate-400">
                    Type any real customer question to verify how Gemini answers using your catalog & customer rules.
                  </p>
                </div>
                <select
                  aria-label="Test reply language"
                  value={testLanguage}
                  onChange={(e) => setTestLanguage(e.target.value as ReplyLanguageOption)}
                  className="glass-well rounded-xl px-2.5 py-1.5 text-xs text-white focus:outline-none"
                >
                  <option value="Auto" className="bg-[#0b1322] text-slate-100">Auto (Match Customer)</option>
                  <option value="Bengali" className="bg-[#0b1322] text-slate-100">Bengali</option>
                  <option value="English" className="bg-[#0b1322] text-slate-100">English</option>
                  <option value="Hindi" className="bg-[#0b1322] text-slate-100">Hindi</option>
                </select>
              </div>

              <form onSubmit={handleTestGroundedReply} className="mt-4 space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <div className="sm:col-span-4">
                    <label htmlFor="test-customer-name" className="block text-[11px] text-slate-300">
                      Customer Name
                    </label>
                    <input
                      id="test-customer-name"
                      type="text"
                      value={testCustomerName}
                      onChange={(e) => setTestCustomerName(e.target.value)}
                      className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                  </div>
                  <div className="sm:col-span-8">
                    <label htmlFor="test-customer-question" className="block text-[11px] text-slate-300">
                      Customer WhatsApp Question
                    </label>
                    <input
                      id="test-customer-question"
                      type="text"
                      required
                      value={testQuestion}
                      onChange={(e) => setTestQuestion(e.target.value)}
                      placeholder="Ask about price, product, service, delivery..."
                      className="glass-well mt-1 w-full rounded-xl px-3 py-2 text-xs text-white focus:outline-none"
                    />
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={testingReply || !testQuestion.trim() || !geminiConfigured}
                    className="glass-btn-primary inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-xs whitespace-nowrap shrink-0"
                  >
                    {testingReply ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Send className="h-3.5 w-3.5" />
                    )}
                    <span>{testingReply ? 'Generating Answer...' : 'Test Auto-Reply Answer'}</span>
                  </button>
                </div>
              </form>

              {testResult && (
                <div
                  data-testid="grounded-reply-result"
                  className="glass-bubble-out mt-4 rounded-2xl p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-teal-200">
                    <span className="font-semibold">
                      Live WhatsApp Auto-Reply Preview
                      {testResult.detectedLanguage
                        ? ` · ${testLanguage === 'Auto' ? `Auto → ${testResult.detectedLanguage}` : testResult.detectedLanguage}`
                        : ''}
                    </span>
                    <span className="font-mono text-teal-200/80">{testResult.model}</span>
                  </div>

                  <p className="mt-2 whitespace-pre-wrap text-sm leading-relaxed text-slate-50">
                    {testResult.reply}
                  </p>

                  <div className="mt-3 border-t border-white/10 pt-2.5 font-mono text-[11px] text-slate-300">
                    Matched Rule:{' '}
                    <span className="text-teal-200">
                      {testResult.matchedRuleTitle || 'General Catalog Context'}
                    </span>
                    {testResult.matchedCatalogItems.length > 0 && (
                      <>
                        {' · '}Catalog:{' '}
                        <span className="text-teal-200">{testResult.matchedCatalogItems.join(', ')}</span>
                      </>
                    )}
                  </div>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}
