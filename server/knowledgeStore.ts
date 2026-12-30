import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AutoReplyRule, CatalogItem, CompanyKnowledgeBase, LanguageOption } from '../src/shared/types';
import { COMPANY_PRESETS } from '../src/shared/presets';
import { parseKeywordList } from '../src/shared/knowledge';
import { DATA_DIR, ensureDirectories } from './storage';

const KNOWLEDGE_FILE = path.resolve(DATA_DIR, 'knowledge_base.json');

type KnowledgeMap = Record<string, CompanyKnowledgeBase>;

function createDefaultKnowledge(): KnowledgeMap {
  return {
    'biswaz-interior': {
      companyId: 'biswaz-interior',
      businessNotes:
        'Main Office: আনন্দপল্লী, করিমপুর, নদীয়া (Anandapally, Karimpur, Nadia, West Bengal) — এমএলএ অফিসের কাছে (Near MLA Office), পুরনো সিনেমা হলের কাছে (Near Old Cinema Hall), পান্না দেবী কলেজের উল্টো দিকের রাস্তায় (Opposite Panna Devi College Road). Google Maps Link: https://share.google/KdjHcCoao5mbi0iwQ | Direct Call / Phone Number: +91 7001537834 (7001537834). Office Hours: Mon–Sat, 10 AM – 8 PM. All floor plans are 100% Vastu-compliant with 2 free revisions. Never promise exact turnkey pricing without knowing plot size (sq ft) and location.',
      catalog: [
        {
          id: 'cat_biswaz_01',
          companyId: 'biswaz-interior',
          kind: 'service',
          name: '2D Vastu Floor Plan + 3D Front Elevation',
          priceRange: '₹12 – ₹18 / sq ft',
          details: 'Includes Vastu room placement, realistic 3D front elevation render, and working column layout.',
          keywords: ['3d', 'home plan', 'elevation', 'duplex', 'vastu', 'floor plan', 'bari', 'plan'],
          active: true,
        },
        {
          id: 'cat_biswaz_02',
          companyId: 'biswaz-interior',
          kind: 'service',
          name: 'Complete Turnkey Interior & Modular Kitchen',
          priceRange: 'Starts ₹1.8 Lakh (Kitchen) / ₹950+ per sq ft (Full Interior)',
          details: 'Waterproof BWP Marine ply, soft-close branded hardware, false ceiling, lighting & 3D walkthrough.',
          keywords: ['interior', 'kitchen', 'modular', 'ceiling', 'wardrobe', 'turnkey', 'flat'],
          active: true,
        },
        {
          id: 'cat_biswaz_03',
          companyId: 'biswaz-interior',
          kind: 'product',
          name: 'Ready-Made Duplex Plan PDF Bundle',
          priceRange: '₹4,999 flat package',
          details: 'Instant delivery of curated 1000–1600 sq ft duplex plans with elevation PDF and structural sheet.',
          keywords: ['ready', 'pdf', 'brochure', 'bundle', 'sample'],
          active: true,
        },
      ],
      rules: [
        {
          id: 'rule_biswaz_contact_phone',
          companyId: 'biswaz-interior',
          customerType: 'Direct Phone Number / Call Request',
          triggerKeywords: [
            'phone',
            'number',
            'mobile',
            'call',
            'contact',
            'private number',
            'phn',
            'ফোন',
            'নম্বর',
            'নাম্বার',
            'কল',
            'কথা বলব',
            'फ़ोन',
            'नंबर',
            'कॉल',
          ],
          instruction:
            'Immediately and clearly share our direct call number +91 7001537834 (7001537834) without hesitation. Mention they can call between 10 AM – 8 PM (Mon–Sat).',
          replyTemplate:
            'অবশ্যই, আপনি সরাসরি আমাদের এই নম্বরে কল করতে পারেন: 📞 +91 7001537834 (সোম–শনি, সকাল ১০টা থেকে রাত ৮টা)। কল করার আগে চাইলে আপনার সুবিধাজনক সময়টাও জানিয়ে রাখতে পারেন।',
          language: 'Bengali',
          priority: 15,
          active: true,
        },
        {
          id: 'rule_biswaz_02',
          companyId: 'biswaz-interior',
          customerType: 'Office Address, Location, Map & Site Visit',
          triggerKeywords: [
            'visit',
            'office',
            'address',
            'location',
            'map',
            'google map',
            'kothay',
            'karimpur',
            'meet',
            'dekhte',
            'ঠিকানা',
            'অফিস',
            'লোকেশন',
            'কোথায়',
            'কোথায়',
            'ম্যাপ',
            'ভিজিট',
            'पता',
            'ऑफिस',
            'लोकेशन',
          ],
          instruction:
            'Always share the FULL main office address with all landmarks (আনন্দপল্লী, করিমপুর, নদীয়া — এমএলএ অফিসের কাছে, পুরনো সিনেমা হলের কাছে, পান্না দেবী কলেজের উল্টো দিকের রাস্তায়), the exact Google Maps link (https://share.google/KdjHcCoao5mbi0iwQ), and direct call number (+91 7001537834).',
          replyTemplate:
            'আমাদের মেইন অফিসের ঠিকানা: আনন্দপল্লী, করিমপুর, নদীয়া (এমএলএ অফিসের কাছে, পুরনো সিনেমা হলের কাছে, পান্না দেবী কলেজের উল্টো দিকের রাস্তায়)।\n📍 Google Maps: https://share.google/KdjHcCoao5mbi0iwQ\n📞 কল করুন: +91 7001537834 (সোম–শনি, সকাল ১০টা–রাত ৮টা)। আপনি কবে আসতে চাইছেন বা সাইট ভিজিট করাতে চান বলবেন?',
          language: 'Bengali',
          priority: 15,
          active: true,
        },
        {
          id: 'rule_biswaz_01',
          companyId: 'biswaz-interior',
          customerType: 'Price / Cost Inquiry Customer',
          triggerKeywords: ['koto', 'price', 'rate', 'cost', 'khoroch', 'budget', 'package', 'দাম', 'খরচ'],
          instruction:
            'Give transparent starting rate (₹12/sq ft for 3D Plan or ₹1.8L+ for Modular Kitchen) and politely ask for their plot size (sq ft) and location.',
          replyTemplate:
            'আমাদের 2D Vastu Floor Plan ও 3D Elevation মাত্র ₹12/sq ft থেকে শুরু হয়, আর Modular Kitchen শুরু ₹1.8 লক্ষ থেকে। সঠিক বাজেট জানাতে আপনার জমির মাপ (sq ft) ও লোকেশনটা একটু জানাবেন? 🏡',
          language: 'Bengali',
          priority: 10,
          active: true,
        },
      ],
    },
    'super-marble-karimpur': {
      companyId: 'super-marble-karimpur',
      businessNotes:
        'Showroom: Super Marble Karimpur, Nadia (Open 9:30 AM – 8:30 PM). Direct factory-rate pricing with wholesale builder discounts on bulk orders above 1,000 sq ft.',
      catalog: [
        {
          id: 'cat_marble_01',
          companyId: 'super-marble-karimpur',
          kind: 'product',
          name: '4x2 Italian Finish Vitrified Tiles (GVT/PGVT)',
          priceRange: '₹48 – ₹75 / sq ft',
          details: 'High-gloss and satin matte Italian marble veins, scratch-resistant nano-polished finish.',
          keywords: ['tile', 'tiles', '4x2', 'vitrified', 'italian', 'floor', 'glossy', 'টাইলস'],
          active: true,
        },
        {
          id: 'cat_marble_02',
          companyId: 'super-marble-karimpur',
          kind: 'product',
          name: 'Black Galaxy & Kitchen Countertop Granite',
          priceRange: '₹155 – ₹230 / sq ft',
          details: '18mm thick mirror-polished South Indian granite slabs ideal for kitchen platforms and stairs.',
          keywords: ['granite', 'black galaxy', 'kitchen', 'slab', 'stair', 'গ্রানাইট'],
          active: true,
        },
        {
          id: 'cat_marble_03',
          companyId: 'super-marble-karimpur',
          kind: 'product',
          name: 'Branded Sanitaryware & CP Bath Fittings',
          priceRange: 'Full bathroom set from ₹14,500',
          details: 'Wall-hung commodes, tabletop basins, diverters, and 7-year warranty CP fittings.',
          keywords: ['sanitary', 'bathroom', 'basin', 'commode', 'tap', 'fittings', 'বাথরুম'],
          active: true,
        },
      ],
      rules: [
        {
          id: 'rule_marble_01',
          companyId: 'super-marble-karimpur',
          customerType: 'Stock & Rate Inquiry Customer',
          triggerKeywords: ['stock', 'rate', 'price', 'koto', 'ache', 'tiles', 'granite', 'দাম', 'স্টক'],
          instruction:
            'Confirm fresh showroom stock in Karimpur, share starting per-sq-ft price, and ask total area (sq ft) for bulk builder discount.',
          replyTemplate:
            'নমস্কার! Super Marble Karimpur-এ 4x2 Italian finish tiles (₹48/sq ft থেকে) ও Black Galaxy granite ফ্রেস স্টকে আছে। আপনার মোট কত sq ft লাগবে জানালে বেস্ট হোলসেল রেট দিয়ে দেব ✨',
          language: 'Bengali',
          priority: 10,
          active: true,
        },
      ],
    },
    'hs-fit-club': {
      companyId: 'hs-fit-club',
      businessNotes:
        'H&S Fit Club, Karimpur. Morning 5:30 AM–10:30 AM, Evening 4:30 PM–9:30 PM. Complimentary 1-day trial pass available for first-time visitors.',
      catalog: [
        {
          id: 'cat_gym_01',
          companyId: 'hs-fit-club',
          kind: 'service',
          name: '90-Day Body Transformation Batch',
          priceRange: '₹3,999 (All-inclusive 3 months)',
          details: 'Structured fat-loss/muscle-gain training, weekly progress tracking, and Indian home-diet chart.',
          keywords: ['transformation', '3 month', '90 day', 'fat loss', 'weight', 'batch'],
          active: true,
        },
        {
          id: 'cat_gym_02',
          companyId: 'hs-fit-club',
          kind: 'service',
          name: 'Monthly Gym & Cardio Membership',
          priceRange: '₹1,200 / month',
          details: 'Full access to strength machines, free weights, cardio zone, and floor trainer support.',
          keywords: ['fees', 'fee', 'monthly', 'membership', 'timing', 'gym', 'evening', 'morning'],
          active: true,
        },
      ],
      rules: [
        {
          id: 'rule_gym_01',
          companyId: 'hs-fit-club',
          customerType: 'Fees & Batch Timing Inquiry',
          triggerKeywords: ['fees', 'timing', 'batch', 'price', 'evening', 'morning', 'trial'],
          instruction:
            'Share morning/evening timings, monthly & 3-month transformation fees, and invite them for a free 1-day trial.',
          replyTemplate:
            'Hi! H&S Fit Club Karimpur runs 5:30–10:30 AM & 4:30–9:30 PM. Monthly is ₹1,200 and our 3-Month Transformation Batch is ₹3,999 (with Indian diet plan). Would you like to book a free 1-day trial tomorrow? 💪',
          language: 'English',
          priority: 10,
          active: true,
        },
      ],
    },
    'biswaz-growth-academy': {
      companyId: 'biswaz-growth-academy',
      businessNotes:
        'B2B AI Automation & Multi-Agent Setup for local businesses, clinics, real estate, and agencies. Offer a free 15-minute live Zoom/WhatsApp walkthrough.',
      catalog: [
        {
          id: 'cat_growth_01',
          companyId: 'biswaz-growth-academy',
          kind: 'service',
          name: 'Done-For-You WhatsApp AI Auto-Reply & CRM Bot',
          priceRange: 'Starts ₹15,000 one-time setup',
          details: '24/7 multilingual WhatsApp AI assistant, lead capture, follow-up campaigns, and zero-code dashboard.',
          keywords: ['whatsapp', 'automation', 'ai', 'agent', 'bot', 'crm', 'demo', 'setup'],
          active: true,
        },
      ],
      rules: [
        {
          id: 'rule_growth_01',
          companyId: 'biswaz-growth-academy',
          customerType: 'Business Owner Demo / Pricing Inquiry',
          triggerKeywords: ['demo', 'price', 'setup', 'automation', 'business', 'cost'],
          instruction:
            'Explain practical ROI (instant lead response + automated follow-ups) and ask their business type to schedule a 15-min live demo.',
          replyTemplate:
            'Hi! Our Done-For-You WhatsApp AI & Multi-Agent Setup starts at ₹15,000 and automates 80% of lead replies and follow-ups. What business do you run so I can show a tailored 15-min live demo?',
          language: 'English',
          priority: 10,
          active: true,
        },
      ],
    },
    'jobwala-eit': {
      companyId: 'jobwala-eit',
      businessNotes:
        'Jobwala / EIT Kolkata Desk. Verified Gulf (UAE, Saudi, Qatar) & Europe technical, hospitality, and driver work permits. Always request passport validity & updated CV.',
      catalog: [
        {
          id: 'cat_job_01',
          companyId: 'jobwala-eit',
          kind: 'service',
          name: 'Gulf & Europe Skilled Work Permit Processing',
          priceRange: 'Transparent role-wise processing (Zero hidden charges)',
          details: 'Direct employer interviews for drivers, electricians, welders, chefs, and warehouse staff.',
          keywords: ['dubai', 'gulf', 'europe', 'driver', 'technician', 'visa', 'work permit', 'job', 'document'],
          active: true,
        },
      ],
      rules: [
        {
          id: 'rule_job_01',
          companyId: 'jobwala-eit',
          customerType: 'Visa Documents & Eligibility Candidate',
          triggerKeywords: ['document', 'documents', 'passport', 'visa', 'dubai', 'europe', 'driver', 'cv'],
          instruction:
            'List the 4 required basic documents (Valid Passport, Updated CV, Experience/License copy, Passport photo) and invite them to send their CV on WhatsApp.',
          replyTemplate:
            'Namaste! Gulf ya Europe work permit ke liye Valid Passport, Updated CV, Experience/License copy aur Photo chahiye hota hai. Aap apna CV yahin WhatsApp par bhej dijiye, hum free eligibility check karke batayenge.',
          language: 'Hindi',
          priority: 10,
          active: true,
        },
      ],
    },
  };
}

function loadAllKnowledge(): KnowledgeMap {
  ensureDirectories();
  if (!fs.existsSync(KNOWLEDGE_FILE)) {
    const defaults = createDefaultKnowledge();
    fs.writeFileSync(KNOWLEDGE_FILE, JSON.stringify(defaults, null, 2), 'utf8');
    return defaults;
  }
  try {
    const raw = fs.readFileSync(KNOWLEDGE_FILE, 'utf8');
    const parsed = JSON.parse(raw) as KnowledgeMap;
    const defaults = createDefaultKnowledge();
    for (const preset of COMPANY_PRESETS) {
      if (!parsed[preset.id]) {
        parsed[preset.id] = defaults[preset.id] ?? {
          companyId: preset.id,
          businessNotes: '',
          catalog: [],
          rules: [],
        };
      }
    }
    return parsed;
  } catch {
    const defaults = createDefaultKnowledge();
    fs.writeFileSync(KNOWLEDGE_FILE, JSON.stringify(defaults, null, 2), 'utf8');
    return defaults;
  }
}

function saveAllKnowledge(map: KnowledgeMap): void {
  ensureDirectories();
  fs.writeFileSync(KNOWLEDGE_FILE, JSON.stringify(map, null, 2), 'utf8');
}

export function getCompanyKnowledge(companyId: string): CompanyKnowledgeBase {
  const validId = COMPANY_PRESETS.some((p) => p.id === companyId) ? companyId : COMPANY_PRESETS[0].id;
  const map = loadAllKnowledge();
  return (
    map[validId] ?? {
      companyId: validId,
      businessNotes: '',
      catalog: [],
      rules: [],
    }
  );
}

export function updateBusinessNotes(companyId: string, notes: string): CompanyKnowledgeBase {
  const map = loadAllKnowledge();
  const kb = getCompanyKnowledge(companyId);
  kb.businessNotes = (notes ?? '').trim().slice(0, 3000);
  map[kb.companyId] = kb;
  saveAllKnowledge(map);
  return kb;
}

export function addCatalogItem(
  companyId: string,
  input: {
    kind: 'product' | 'service';
    name: string;
    priceRange?: string;
    details: string;
    keywords?: string | string[];
  }
): { item: CatalogItem; knowledge: CompanyKnowledgeBase } {
  const name = (input.name ?? '').trim();
  const details = (input.details ?? '').trim();
  if (!name) throw new Error('Product or service name is required.');
  if (!details) throw new Error('Product or service details are required.');

  const map = loadAllKnowledge();
  const kb = getCompanyKnowledge(companyId);

  const item: CatalogItem = {
    id: `cat_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    companyId: kb.companyId,
    kind: input.kind === 'service' ? 'service' : 'product',
    name: name.slice(0, 140),
    priceRange: (input.priceRange ?? '').trim().slice(0, 100) || 'On request',
    details: details.slice(0, 600),
    keywords: parseKeywordList(input.keywords ?? name),
    active: true,
  };

  kb.catalog = [item, ...kb.catalog].slice(0, 60);
  map[kb.companyId] = kb;
  saveAllKnowledge(map);
  return { item, knowledge: kb };
}

export function deleteCatalogItem(companyId: string, itemId: string): CompanyKnowledgeBase {
  const map = loadAllKnowledge();
  const kb = getCompanyKnowledge(companyId);
  kb.catalog = kb.catalog.filter((c) => c.id !== itemId);
  map[kb.companyId] = kb;
  saveAllKnowledge(map);
  return kb;
}

export function addAutoReplyRule(
  companyId: string,
  input: {
    customerType: string;
    triggerKeywords?: string | string[];
    instruction: string;
    replyTemplate?: string;
    language?: LanguageOption;
    priority?: number;
  }
): { rule: AutoReplyRule; knowledge: CompanyKnowledgeBase } {
  const customerType = (input.customerType ?? '').trim();
  const instruction = (input.instruction ?? '').trim();
  if (!customerType) throw new Error('Customer type / scenario title is required.');
  if (!instruction && !(input.replyTemplate ?? '').trim()) {
    throw new Error('Provide either an answering instruction or a prepared reply template.');
  }

  const map = loadAllKnowledge();
  const kb = getCompanyKnowledge(companyId);

  const validLang: LanguageOption =
    input.language === 'Bengali' || input.language === 'Hindi' || input.language === 'English'
      ? input.language
      : 'Bengali';

  const rule: AutoReplyRule = {
    id: `rule_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
    companyId: kb.companyId,
    customerType: customerType.slice(0, 140),
    triggerKeywords: parseKeywordList(input.triggerKeywords ?? customerType),
    instruction: (instruction || 'Follow the prepared reply template warmly.').slice(0, 600),
    replyTemplate: (input.replyTemplate ?? '').trim().slice(0, 700),
    language: validLang,
    priority: Math.max(1, Math.min(20, Math.round(Number(input.priority) || 10))),
    active: true,
  };

  kb.rules = [rule, ...kb.rules].slice(0, 60);
  map[kb.companyId] = kb;
  saveAllKnowledge(map);
  return { rule, knowledge: kb };
}

export function toggleAutoReplyRule(companyId: string, ruleId: string, active: boolean): CompanyKnowledgeBase {
  const map = loadAllKnowledge();
  const kb = getCompanyKnowledge(companyId);
  kb.rules = kb.rules.map((r) => (r.id === ruleId ? { ...r, active: Boolean(active) } : r));
  map[kb.companyId] = kb;
  saveAllKnowledge(map);
  return kb;
}

export function deleteAutoReplyRule(companyId: string, ruleId: string): CompanyKnowledgeBase {
  const map = loadAllKnowledge();
  const kb = getCompanyKnowledge(companyId);
  kb.rules = kb.rules.filter((r) => r.id !== ruleId);
  map[kb.companyId] = kb;
  saveAllKnowledge(map);
  return kb;
}

export function mergeGeneratedPlaybook(
  companyId: string,
  generated: {
    businessNotes?: string;
    catalogItems: {
      kind: 'product' | 'service';
      name: string;
      priceRange: string;
      details: string;
      keywords: string[];
    }[];
    rules: {
      customerType: string;
      triggerKeywords: string[];
      instruction: string;
      replyTemplate: string;
      language: LanguageOption;
    }[];
  }
): { addedCatalog: number; addedRules: number; knowledge: CompanyKnowledgeBase } {
  const map = loadAllKnowledge();
  const kb = getCompanyKnowledge(companyId);

  if (generated.businessNotes && generated.businessNotes.trim()) {
    kb.businessNotes = kb.businessNotes
      ? `${kb.businessNotes}\n${generated.businessNotes.trim()}`.slice(0, 3000)
      : generated.businessNotes.trim().slice(0, 3000);
  }

  let addedCatalog = 0;
  for (const item of generated.catalogItems) {
    const cleanName = (item.name ?? '').trim();
    if (!cleanName) continue;
    kb.catalog.unshift({
      id: `cat_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      companyId: kb.companyId,
      kind: item.kind === 'service' ? 'service' : 'product',
      name: cleanName.slice(0, 140),
      priceRange: (item.priceRange ?? '').trim().slice(0, 100) || 'On request',
      details: (item.details ?? '').trim().slice(0, 600),
      keywords: parseKeywordList(item.keywords?.length ? item.keywords : cleanName),
      active: true,
    });
    addedCatalog += 1;
  }

  let addedRules = 0;
  for (const rule of generated.rules) {
    const cleanType = (rule.customerType ?? '').trim();
    if (!cleanType) continue;
    kb.rules.unshift({
      id: `rule_${Date.now()}_${crypto.randomBytes(2).toString('hex')}`,
      companyId: kb.companyId,
      customerType: cleanType.slice(0, 140),
      triggerKeywords: parseKeywordList(rule.triggerKeywords?.length ? rule.triggerKeywords : cleanType),
      instruction: (rule.instruction ?? '').trim().slice(0, 600),
      replyTemplate: (rule.replyTemplate ?? '').trim().slice(0, 700),
      language: rule.language,
      priority: 12,
      active: true,
    });
    addedRules += 1;
  }

  kb.catalog = kb.catalog.slice(0, 60);
  kb.rules = kb.rules.slice(0, 60);
  map[kb.companyId] = kb;
  saveAllKnowledge(map);

  return { addedCatalog, addedRules, knowledge: kb };
}
