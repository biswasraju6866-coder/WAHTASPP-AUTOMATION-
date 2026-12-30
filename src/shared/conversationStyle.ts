/**
 * Pure conversation-continuity helpers that prevent robotic repeated greetings
 * ("নমস্কার!", "Hello!", "नमस्ते!") in ongoing WhatsApp conversations.
 */

export interface ConversationTurn {
  fromMe: boolean;
  text: string;
}

/**
 * Returns true if the business has already sent at least one message earlier
 * in this conversation thread (meaning the customer has already been greeted
 * and subsequent replies should continue naturally without repeating greetings).
 */
export function hasOngoingConversation(recentHistory?: ConversationTurn[]): boolean {
  if (!recentHistory || recentHistory.length === 0) return false;
  return recentHistory.some((m) => m.fromMe && Boolean(m.text?.trim()));
}

/**
 * Deterministically strips redundant opening greetings ("নমস্কার!", "নমস্কার রাজু দা,",
 * "Hello!", "Hi Surojit,", "नमस्ते जी!", "Welcome to ...") when we are ALREADY
 * mid-conversation with a customer.
 *
 * Never modifies the first reply in a fresh chat (`isOngoing === false`), and never
 * empties a message if stripping would leave fewer than 6 characters.
 */
export function stripRepeatedGreeting(reply: string, isOngoing: boolean): string {
  const trimmed = (reply ?? '').trim();
  if (!isOngoing || !trimmed) return trimmed;

  let current = trimmed;

  // Strip up to 2 leading greeting / welcome clauses (e.g., "নমস্কার রাজু দা! BISWAZ-এ স্বাগতম। ...")
  const patterns: RegExp[] = [
    // Bengali greetings with optional name/honorific (e.g., "নমস্কার!", "নমস্কার দাদা,", "নমস্কার রাজু জি!", "হ্যালো দাদা,")
    /^(?:নমস্কার|নমস্তে|হ্যালো|হাই|আসসালামু\s+আলাইকুম|সুপ্রভাত|শুভ\s+(?:সকাল|দুপুর|বিকেল|সন্ধ্যা|রাত্রি))(?:\s+[^\s!?,।.:\n]{1,20}){0,3}\s*[!?,।.:]+\s*/u,
    // Bengali welcome clause (e.g., "BISWAZ INTERIOR & HOME PLAN-এ আপনাকে স্বাগতম।")
    /^[^!?\n।.]{0,70}(?:স্বাগতম|স্বাগত)\s*[!।.]*\s*(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*)?/u,
    // English greetings with optional name (e.g., "Hello!", "Hi Raju,", "Hey there!", "Good morning,")
    /^(?:hello|hi|hey|hii+|namaskar|namaste|good\s+(?:morning|afternoon|evening))(?:\s+[A-Za-z\p{L}.'-]{1,20}){0,2}\s*[!?,.]+\s*/iu,
    // English welcome clause (e.g., "Welcome to BISWAZ INTERIOR & HOME PLAN.")
    /^welcome\s+to\s+[^!?\n.]{1,70}[!.।]*\s*(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*)?/iu,
    // Hindi greetings with optional name/honorific (e.g., "नमस्ते!", "नमस्ते जी,", "नमस्कार भैया,")
    /^(?:नमस्ते|नमस्कार|हेलो|हाय)(?:\s+[^\s!?,।.:\n]{1,20}){0,2}\s*[!?,।.:]+\s*/u,
    // Hindi welcome clause
    /^[^!?\n।.]{0,70}स्वागत\s+है\s*[!।.]*\s*(?:[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]\s*)?/u,
  ];

  for (let pass = 0; pass < 3; pass++) {
    let changed = false;
    for (const re of patterns) {
      const next = current.replace(re, '').trim();
      if (next !== current && next.length >= 8) {
        current = next;
        changed = true;
      }
    }
    if (!changed) break;
  }

  // Capitalize first ASCII letter cleanly if an English greeting was stripped
  if (/^[a-z]/.test(current)) {
    current = current[0].toUpperCase() + current.slice(1);
  }

  return current || trimmed;
}
