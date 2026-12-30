import type { LeadIntentTag, WhatsAppChatMessage } from './types';

export function clampFollowUpDelayMin(raw: number): number {
  if (!Number.isFinite(raw)) return 15;
  return Math.max(2, Math.min(1440, Math.round(raw)));
}

export function clampFollowUpMaxAttempts(raw: number): number {
  if (!Number.isFinite(raw)) return 1;
  return Math.max(1, Math.min(2, Math.round(raw)));
}

const SERIOUS_REQUIREMENT_PATTERNS = [
  /\b(\d{3,5}\s*(sq\.?\s*ft|sqft|sft|katha|kattha|bhk|floor|tala|stor(ey|y)|room|feet))\b/i,
  /\b(budget|lakhs?|lakh|crore|thousand|rs\.?|inr|₹|book|booking|confirm|visit|site\s*visit|meet|meeting|google\s*meet|call|schedule|start|order|buy|join|admission|apply|passport|cv|resume|tomorrow|next\s*week|monday|tuesday|wednesday|thursday|friday|saturday|sunday|pm|am|rat|sokal|bikel)\b/i,
  /(বুক|ভিজিট|মিটিং|কল|শুরু|অর্ডার|পাসপোর্ট|বাজেট|লাখ|হাজার|রাত|সকাল|বিকেল|আগামী|প্ল্যান|কাজ\s*করব|বানাতে\s*চাই)/,
  /(मीटिंग|कॉल|बुक|शुरू|ऑर्डर|बजट|लाख|हजार|कल|अगले)/,
];

const CASUAL_INQUIRY_PATTERNS = [
  /^(hi|hello|hey|hii+|hlw|hm+|ok|okay|price|rate|details|info|cost)[\s?!.]*$/i,
  /^\?+$/,
  /\b(just\s*checking|just\s*asking|only\s*rate|rate\s*koto|price\s*please|dam\s*koto|kitna\s*hai)\b/i,
  /(শুধু\s*জানতে|দাম\s*কত|রেট\s*কত|এমনি\s*জিজ্ঞেস)/,
];

/**
 * Classifies a WhatsApp conversation thread so the business owner immediately sees
 * whether the lead has a Serious Requirement, Casual Inquiry, or is silent after follow-up.
 */
export function classifyLeadIntent(messages: WhatsAppChatMessage[]): LeadIntentTag {
  if (!messages || messages.length === 0) return 'active';

  const customerMsgs = messages.filter((m) => !m.fromMe);
  if (customerMsgs.length === 0) return 'active';

  const latest = messages[messages.length - 1];
  const combinedCustomerText = customerMsgs.map((m) => m.text).join(' ');

  const hasSeriousSignal =
    SERIOUS_REQUIREMENT_PATTERNS.some((re) => re.test(combinedCustomerText)) ||
    customerMsgs.length >= 3;

  if (hasSeriousSignal && !latest.followUpNudge) {
    return 'serious_requirement';
  }

  if (latest.fromMe && latest.followUpNudge) {
    return 'followup_sent';
  }

  if (latest.fromMe) {
    return 'awaiting_reply';
  }

  if (CASUAL_INQUIRY_PATTERNS.some((re) => re.test(combinedCustomerText)) && customerMsgs.length <= 2) {
    return 'casual_inquiry';
  }

  return hasSeriousSignal ? 'serious_requirement' : 'active';
}

export interface FollowUpEligibilityResult {
  eligible: boolean;
  reason?: string;
  attemptNumber: number;
  minutesSilent: number;
}

/**
 * Pure anti-spam safety gate determining whether a silent customer thread should
 * automatically receive a smart qualification follow-up nudge.
 *
 * Strict safety rules:
 * 1. Never nudges group chats.
 * 2. Requires at least one customer message before our reply (never cold-messages).
 * 3. Only nudges threads where our latest reply was an AI auto-reply or previous follow-up
 *    (so turning this ON never blasts unrelated personal/historical chats).
 * 4. Must be silent for >= delayMin minutes and <= 24 hours.
 * 5. Enforces maxAttempts (1 or 2) since the customer's last message.
 */
export function evaluateFollowUpEligibility(params: {
  isGroup: boolean;
  messages: WhatsAppChatMessage[];
  delayMin: number;
  maxAttempts: number;
  nowMs?: number;
}): FollowUpEligibilityResult {
  const nowMs = params.nowMs ?? Date.now();
  if (params.isGroup) {
    return { eligible: false, reason: 'group_chat', attemptNumber: 0, minutesSilent: 0 };
  }

  const messages = params.messages;
  if (!messages || messages.length < 2) {
    return { eligible: false, reason: 'insufficient_history', attemptNumber: 0, minutesSilent: 0 };
  }

  const latest = messages[messages.length - 1];
  if (!latest.fromMe) {
    return { eligible: false, reason: 'customer_spoke_last', attemptNumber: 0, minutesSilent: 0 };
  }

  // Only auto-nudge threads where the bot actually sent the auto-reply or follow-up
  if (!latest.autoReplied && !latest.followUpNudge) {
    return { eligible: false, reason: 'not_bot_managed_reply', attemptNumber: 0, minutesSilent: 0 };
  }

  // Find last customer message index
  let lastCustomerIdx = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (!messages[i].fromMe) {
      lastCustomerIdx = i;
      break;
    }
  }
  if (lastCustomerIdx === -1) {
    return { eligible: false, reason: 'no_customer_message', attemptNumber: 0, minutesSilent: 0 };
  }

  // Count how many follow-up nudges we already sent since the customer's last message
  let followUpsSinceCustomer = 0;
  for (let i = lastCustomerIdx + 1; i < messages.length; i++) {
    if (messages[i].fromMe && messages[i].followUpNudge) {
      followUpsSinceCustomer += 1;
    }
  }

  const maxAttempts = clampFollowUpMaxAttempts(params.maxAttempts);
  if (followUpsSinceCustomer >= maxAttempts) {
    return {
      eligible: false,
      reason: 'max_attempts_reached',
      attemptNumber: followUpsSinceCustomer,
      minutesSilent: Math.max(0, Math.floor((nowMs - latest.timestamp) / 60_000)),
    };
  }

  const elapsedMs = nowMs - latest.timestamp;
  const minutesSilent = Math.max(0, Math.floor(elapsedMs / 60_000));
  const delayMin = clampFollowUpDelayMin(params.delayMin);

  if (elapsedMs < delayMin * 60_000) {
    return {
      eligible: false,
      reason: 'waiting_for_delay',
      attemptNumber: followUpsSinceCustomer + 1,
      minutesSilent,
    };
  }

  // Never auto-nudge threads older than 24 hours
  if (elapsedMs > 24 * 60 * 60_000) {
    return {
      eligible: false,
      reason: 'older_than_24h',
      attemptNumber: followUpsSinceCustomer + 1,
      minutesSilent,
    };
  }

  return {
    eligible: true,
    attemptNumber: followUpsSinceCustomer + 1,
    minutesSilent,
  };
}
