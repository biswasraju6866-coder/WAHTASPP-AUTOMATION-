import { GoogleGenAI, Type } from '@google/genai';
import type {
  CompanyKnowledgeBase,
  LanguageOption,
  ReplyLanguageOption,
} from '../src/shared/types';
import { getCompanyPresetById } from '../src/shared/presets';
import { countEmojis, countWords } from '../src/shared/automation';
import { buildKnowledgePromptContext } from '../src/shared/knowledge';
import { resolveReplyLanguage } from '../src/shared/languageDetect';
import { hasOngoingConversation, stripRepeatedGreeting } from '../src/shared/conversationStyle';

export const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim() || 'gemini-3.5-flash-lite';
const FALLBACK_MODEL = 'gemini-4-hydrogen';
const DEFAULT_AI_TIMEOUT_MS = 20_000;

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

function getClient(): GoogleGenAI {
  if (!isGeminiConfigured()) {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Set it in Settings > Secrets or your local .env file.'
    );
  }
  return new GoogleGenAI({
    apiKey: process.env.GEMINI_API_KEY,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      reject(new Error(`TIMEOUT: ${label} exceeded ${Math.round(timeoutMs / 1000)}s`));
    }, timeoutMs);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

function extractCleanErrorMessage(err: unknown): string {
  const raw = err instanceof Error ? err.message : String(err ?? 'Gemini API request failed.');
  try {
    const parsed = JSON.parse(raw) as { error?: { message?: string; status?: string } };
    if (parsed.error?.message) {
      return parsed.error.message;
    }
  } catch {
    // Raw message is already plain text
  }
  return raw;
}

async function generateWithRetry(params: {
  contents: string;
  systemInstruction: string;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
  timeoutMs?: number;
}): Promise<{ text: string; modelUsed: string }> {
  const ai = getClient();
  const candidates =
    GEMINI_MODEL === FALLBACK_MODEL
      ? [GEMINI_MODEL, GEMINI_MODEL]
      : [GEMINI_MODEL, GEMINI_MODEL, FALLBACK_MODEL];
  const timeoutMs = params.timeoutMs ?? DEFAULT_AI_TIMEOUT_MS;
  let lastError: unknown = null;

  for (let i = 0; i < candidates.length; i++) {
    const model = candidates[i];
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: params.contents,
          config: {
            systemInstruction: params.systemInstruction,
            ...(params.responseMimeType ? { responseMimeType: params.responseMimeType } : {}),
            ...(params.responseSchema ? { responseSchema: params.responseSchema } : {}),
          },
        }),
        timeoutMs,
        `Gemini (${model})`
      );
      const text = (response.text ?? '').trim();
      if (text) {
        return { text, modelUsed: model };
      }
      throw new Error('Gemini returned an empty response.');
    } catch (err) {
      lastError = err;
      const msg = extractCleanErrorMessage(err);
      const isRetryable =
        msg.includes('TIMEOUT') ||
        msg.includes('UND_ERR') ||
        msg.includes('fetch failed') ||
        msg.includes('503') ||
        msg.includes('UNAVAILABLE') ||
        msg.includes('high demand') ||
        msg.includes('429') ||
        msg.includes('404') ||
        msg.includes('NOT_FOUND');

      if (!isRetryable || i === candidates.length - 1) {
        throw new Error(msg);
      }

      await new Promise((resolve) => setTimeout(resolve, 600 * (i + 1)));
    }
  }

  throw new Error(extractCleanErrorMessage(lastError));
}

function languageInstruction(language: LanguageOption): string {
  switch (language) {
    case 'Bengali':
      return 'Write in natural, conversational Kolkata Bengali (use warm everyday Bengali script, never stiff textbook Bengali).';
    case 'Hindi':
      return 'Write in natural, polite Indian business Hindi (Devanagari script or clean conversational Hindi that reads effortlessly on WhatsApp).';
    default:
      return 'Write in crisp, friendly, high-converting Indian business English suitable for WhatsApp.';
  }
}

export async function generateCampaignMessage(params: {
  companyId: string;
  language: LanguageOption;
  offerGoal: string;
  recipientHint?: string;
}): Promise<{
  message: string;
  wordCount: number;
  emojiCount: number;
  model: string;
}> {
  const preset = getCompanyPresetById(params.companyId);

  const systemInstruction = [
    'You are an expert WhatsApp business copywriter for local Indian brands.',
    'Follow these strict rules without exception:',
    '1. Keep the message STRICTLY under 65 words (ideally 35-58 words).',
    '2. Use clean WhatsApp formatting (*bold* only for 1-2 key words, short scannable lines).',
    '3. Include the exact placeholder {name} once in the greeting so each recipient gets personalized.',
    '4. Use AT MOST 2 tasteful emojis in the entire message.',
    '5. End with a low-friction conversational CTA (e.g., reply YES, share plot size, or visit showroom).',
    '6. Output ONLY the final WhatsApp message text — no quotes, no preamble, no explanations.',
    languageInstruction(params.language),
  ].join('\n');

  const prompt = [
    `Company: ${preset.name}`,
    `Category: ${preset.category}`,
    `Location: ${preset.location}`,
    `Services: ${preset.services.join(', ')}`,
    `Brand Tone: ${preset.toneGuidance}`,
    `Target Offer / Campaign Goal: ${params.offerGoal.trim() || preset.defaultOffer}`,
    params.recipientHint ? `Audience Context: ${params.recipientHint.trim()}` : '',
    'Write one natural, high-converting WhatsApp message now.',
  ]
    .filter(Boolean)
    .join('\n');

  const { text, modelUsed } = await generateWithRetry({
    contents: prompt,
    systemInstruction,
  });

  const clean = text.replace(/^["']|["']$/g, '');
  return {
    message: clean,
    wordCount: countWords(clean),
    emojiCount: countEmojis(clean),
    model: modelUsed,
  };
}

export async function draftInboxReply(params: {
  companyId: string;
  language?: ReplyLanguageOption;
  customerName: string;
  incomingText: string;
  knowledge?: CompanyKnowledgeBase;
  recentHistory?: { fromMe: boolean; text: string }[];
}): Promise<{
  reply: string;
  model: string;
  detectedLanguage: LanguageOption;
  matchedRuleTitle?: string;
  matchedCatalogItems: string[];
}> {
  const preset = getCompanyPresetById(params.companyId);
  const grounded = params.knowledge
    ? buildKnowledgePromptContext(params.incomingText, params.knowledge)
    : null;

  const recentCustomerTexts = (params.recentHistory ?? [])
    .filter((m) => !m.fromMe)
    .map((m) => m.text);
  const { effectiveLanguage, isAuto } = resolveReplyLanguage(
    params.language ?? 'Auto',
    params.incomingText,
    recentCustomerTexts
  );

  const isOngoing = hasOngoingConversation(params.recentHistory);

  const systemInstruction = [
    `You are the WhatsApp customer assistant for ${preset.name} (${preset.category}, ${preset.location}).`,
    `Tone: ${preset.toneGuidance}`,
    isAuto
      ? `AUTO-MATCH LANGUAGE RULE (STRICT): Reply in ${effectiveLanguage}. Match the customer's exact language automatically — if they write in Bengali/Banglish reply in natural Kolkata Bengali (বাংলা), if English reply in crisp friendly English, if Hindi/Hinglish reply in natural polite Hindi (हिन्दी).`
      : languageInstruction(effectiveLanguage),
    languageInstruction(effectiveLanguage),
    isOngoing
      ? 'ONGOING CONVERSATION GREETING RULE (CRITICAL): You have ALREADY greeted this customer earlier in this chat. NEVER say "নমস্কার", "হ্যালো", "Hello", "Hi", "नमस्ते", "স্বাগতম", or "Welcome to..." again! Even if a Reference Answer Template below starts with "নমস্কার!" or a welcome line, OMIT the greeting completely and reply directly and naturally like a real human continuing the chat.'
      : 'FIRST MESSAGE GREETING: Since this is the very first reply in the conversation, you may open with one brief, warm greeting.',
    'CONVERSATION MEMORY & HUMAN FLOW:',
    '- Read Recent Conversation History carefully. NEVER re-ask information the customer already gave (such as plot size or location).',
    '- If the customer already refused Google Meet or prefers a direct phone call, office visit, or site visit, respect that choice and DO NOT keep pushing Google Meet.',
    'CRITICAL GROUNDING, PHONE & LOCATION RULES:',
    '- Always answer accurately using the Owner Business Notes, Product/Service Catalog, Prices, and Customer Rules provided below.',
    '- Whenever the customer asks for a phone number, mobile/private number, call, contact info, office address, location, landmarks, or map link, ALWAYS share the EXACT phone number, FULL office address with landmarks, and Google Maps link from Owner Business Notes / Matched Rules verbatim. NEVER deflect, hide, or say "just chat on this WhatsApp" when a phone number or address is given in Business Notes.',
    '- Never invent fake discounts or prices that contradict the catalog.',
    '- If a MATCHED CUSTOMER RULE is present, follow its handling instruction and adapt its reference answer naturally to the ongoing conversation.',
    '- Keep the WhatsApp reply concise (under 65 words, or up to 90 words when sharing full office address + landmarks + map link + phone number), warm, human-like, with at most 1 tasteful emoji.',
    '- End with one clear helpful next-step question only when appropriate.',
    '- Output ONLY the reply message text.',
  ].join('\n');

  const historyBlock =
    params.recentHistory && params.recentHistory.length > 0
      ? `Recent Conversation History:\n${params.recentHistory
          .slice(-10)
          .map((m) => `${m.fromMe ? 'Business' : params.customerName}: ${m.text}`)
          .join('\n')}`
      : '';

  const prompt = [
    grounded?.promptBlock || `Core Services: ${preset.services.join(', ')}`,
    historyBlock,
    `Customer Name: ${params.customerName}`,
    `Latest Customer WhatsApp Message: "${params.incomingText}"`,
    'Write the exact WhatsApp reply now.',
  ]
    .filter(Boolean)
    .join('\n\n');

  const { text, modelUsed } = await generateWithRetry({
    contents: prompt,
    systemInstruction,
  });

  const cleanedReply = stripRepeatedGreeting(text.replace(/^["']|["']$/g, '').trim(), isOngoing);

  return {
    reply: cleanedReply,
    model: modelUsed,
    detectedLanguage: effectiveLanguage,
    matchedRuleTitle: grounded?.matchedRule?.customerType,
    matchedCatalogItems: grounded?.matchedCatalog.map((c) => c.name) ?? [],
  };
}

/**
 * Generates a subtle, persuasive, psychology-backed WhatsApp follow-up message
 * when a customer hasn't replied to our previous answer — designed to effortlessly
 * reveal whether they were casually inquiring or have a real upcoming requirement.
 */
export async function draftSmartFollowUp(params: {
  companyId: string;
  language?: ReplyLanguageOption;
  customerName: string;
  attemptNumber?: number;
  minutesSilent?: number;
  knowledge?: CompanyKnowledgeBase;
  recentHistory: { fromMe: boolean; text: string }[];
}): Promise<{
  reply: string;
  model: string;
  detectedLanguage: LanguageOption;
}> {
  const preset = getCompanyPresetById(params.companyId);
  const customerTexts = params.recentHistory.filter((m) => !m.fromMe).map((m) => m.text);
  const latestCustomerText = customerTexts[customerTexts.length - 1] || '';

  const { effectiveLanguage } = resolveReplyLanguage(
    params.language ?? 'Auto',
    latestCustomerText,
    customerTexts.slice(0, -1)
  );

  const grounded =
    params.knowledge && latestCustomerText
      ? buildKnowledgePromptContext(latestCustomerText, params.knowledge)
      : null;

  const attempt = params.attemptNumber ?? 1;

  const systemInstruction = [
    `You are a senior consultative WhatsApp sales advisor for ${preset.name} (${preset.category}, ${preset.location}).`,
    `Tone: ${preset.toneGuidance}`,
    languageInstruction(effectiveLanguage),
    'SMART FOLLOW-UP & INTENT QUALIFICATION STRATEGY:',
    '- The customer messaged earlier, we replied, and they have stayed silent for a while.',
    '- NEVER repeat formal greetings like "নমস্কার!" or "Welcome to..." — continue casually like a real human checking back in.',
    '- DO NOT sound pushy, needy, or robotic (NEVER say "Please reply" or "Why didn\'t you respond?").',
    '- Instead, write a warm, clever, low-pressure message that makes it effortless for the customer to reveal their TRUE intent (whether it was just a casual price check OR an actual project/requirement).',
    '- Use subtle A/B micro-choice framing tailored to their previous message — e.g., gently ask if they are just exploring ideas/rates for later, OR planning to get started soon (and offer a helpful tailored sample, rough estimate, or free quick consultation depending on their choice).',
    attempt > 1
      ? '- This is Follow-Up #2 (final soft touch): keep it ultra-short (under 35 words) and zero-pressure so they feel comfortable replying even with 1 word.'
      : '- Keep the message under 52 words, natural and human-like, with at most 1 tasteful emoji.',
    '- Output ONLY the final WhatsApp follow-up message text.',
  ].join('\n');

  const historyBlock = params.recentHistory
    .slice(-6)
    .map((m) => `${m.fromMe ? 'Business' : params.customerName}: ${m.text}`)
    .join('\n');

  const prompt = [
    grounded?.promptBlock || `Core Services: ${preset.services.join(', ')}`,
    `Customer Name: ${params.customerName}`,
    `Follow-Up Attempt #: ${attempt}${params.minutesSilent ? ` (silent ~${params.minutesSilent} mins)` : ''}`,
    `Conversation So Far:\n${historyBlock || '(Customer sent an earlier inquiry)'}`,
    `Write the smart qualification follow-up in ${effectiveLanguage} now.`,
  ].join('\n\n');

  const { text, modelUsed } = await generateWithRetry({
    contents: prompt,
    systemInstruction,
  });

  return {
    reply: text.replace(/^["']|["']$/g, ''),
    model: modelUsed,
    detectedLanguage: effectiveLanguage,
  };
}

export async function generateKnowledgePlaybook(params: {
  companyId: string;
  language: LanguageOption;
  ownerBrief: string;
}): Promise<{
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
  model: string;
}> {
  const preset = getCompanyPresetById(params.companyId);

  const systemInstruction = [
    `You are setting up a real WhatsApp Auto-Reply Brain for ${preset.name} (${preset.category}, ${preset.location}).`,
    'The business owner has described their products, services, and the types of customers they receive (in Bengali, Hindi, or English).',
    'Extract and generate:',
    '1. catalogItems: 2 to 5 structured products or services mentioned (with realistic priceRange, concise details, and multilingual trigger keywords including Bengali/Banglish/English terms customers actually type on WhatsApp).',
    '2. rules: 3 to 5 high-converting Customer-Type Auto-Reply Rules covering the customer scenarios described by the owner, each with:',
    '   - customerType (short clear scenario name)',
    '   - triggerKeywords (5–8 real keywords customers type, including Banglish/English/Bengali or Hindi words)',
    '   - instruction (clear rule telling the AI how to answer this customer type)',
    '   - replyTemplate (a natural, ready-to-send WhatsApp answer under 60 words with max 1 emoji)',
    languageInstruction(params.language),
  ].join('\n');

  const responseSchema = {
    type: Type.OBJECT,
    properties: {
      catalogItems: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            kind: { type: Type.STRING, description: 'Either "product" or "service"' },
            name: { type: Type.STRING },
            priceRange: { type: Type.STRING },
            details: { type: Type.STRING },
            keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['kind', 'name', 'priceRange', 'details', 'keywords'],
        },
      },
      rules: {
        type: Type.ARRAY,
        items: {
          type: Type.OBJECT,
          properties: {
            customerType: { type: Type.STRING },
            triggerKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            instruction: { type: Type.STRING },
            replyTemplate: { type: Type.STRING },
          },
          required: ['customerType', 'triggerKeywords', 'instruction', 'replyTemplate'],
        },
      },
    },
    required: ['catalogItems', 'rules'],
  };

  const prompt = [
    `Business: ${preset.name} (${preset.category}, ${preset.location})`,
    `Preferred Reply Language: ${params.language}`,
    `Owner Instructions & Details:\n${params.ownerBrief.trim()}`,
    'Generate the structured Products/Services catalog items and ready-to-use Customer-Type Auto-Reply Rules in JSON.',
  ].join('\n\n');

  const { text, modelUsed } = await generateWithRetry({
    contents: prompt,
    systemInstruction,
    responseMimeType: 'application/json',
    responseSchema,
    timeoutMs: 20_000,
  });

  const cleanedJson = text.replace(/^```(?:json)?\s*|\s*```$/gi, '').trim();
  const parsed = JSON.parse(cleanedJson) as {
    catalogItems?: {
      kind?: string;
      name?: string;
      priceRange?: string;
      details?: string;
      keywords?: string[];
    }[];
    rules?: {
      customerType?: string;
      triggerKeywords?: string[];
      instruction?: string;
      replyTemplate?: string;
    }[];
  };

  const catalogItems = (parsed.catalogItems ?? [])
    .filter((item) => Boolean(item?.name?.trim()))
    .map((item) => ({
      kind: (item.kind?.toLowerCase() === 'service' ? 'service' : 'product') as 'product' | 'service',
      name: String(item.name).trim(),
      priceRange: String(item.priceRange || 'On request').trim(),
      details: String(item.details || '').trim(),
      keywords: Array.isArray(item.keywords) ? item.keywords.map(String) : [],
    }));

  const rules = (parsed.rules ?? [])
    .filter((rule) => Boolean(rule?.customerType?.trim()))
    .map((rule) => ({
      customerType: String(rule.customerType).trim(),
      triggerKeywords: Array.isArray(rule.triggerKeywords) ? rule.triggerKeywords.map(String) : [],
      instruction: String(rule.instruction || '').trim(),
      replyTemplate: String(rule.replyTemplate || '').trim(),
      language: params.language,
    }));

  return { catalogItems, rules, model: modelUsed };
}
