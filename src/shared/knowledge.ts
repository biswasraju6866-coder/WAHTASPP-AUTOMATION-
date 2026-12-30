import type { AutoReplyRule, CatalogItem, CompanyKnowledgeBase } from './types';

function normalizeSearchText(text: string): string {
  return (text ?? '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseKeywordList(input: string | string[]): string[] {
  const rawList = Array.isArray(input) ? input : (input ?? '').split(/[,;\n]+/);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of rawList) {
    const clean = item.trim();
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(clean);
    }
  }
  return result.slice(0, 20);
}

export function scoreKeywordMatches(incomingText: string, keywords: string[], fallbackTitle = ''): number {
  const normalizedMsg = normalizeSearchText(incomingText);
  if (!normalizedMsg) return 0;

  let score = 0;
  for (const kw of keywords) {
    const cleanKw = normalizeSearchText(kw);
    if (cleanKw.length >= 2 && normalizedMsg.includes(cleanKw)) {
      score += cleanKw.includes(' ') ? 3 : 2;
    }
  }

  if (fallbackTitle) {
    const titleWords = normalizeSearchText(fallbackTitle)
      .split(' ')
      .filter((w) => w.length >= 3);
    for (const word of titleWords) {
      if (normalizedMsg.includes(word)) {
        score += 1;
      }
    }
  }

  return score;
}

export function findMatchingCatalogItems(incomingText: string, catalog: CatalogItem[], maxItems = 4): CatalogItem[] {
  const active = catalog.filter((item) => item.active);
  const scored = active
    .map((item) => ({
      item,
      score: scoreKeywordMatches(incomingText, item.keywords, item.name),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  return scored.slice(0, maxItems).map((s) => s.item);
}

export function findMatchingCustomerRule(incomingText: string, rules: AutoReplyRule[]): AutoReplyRule | null {
  const active = rules.filter((rule) => rule.active);
  const scored = active
    .map((rule) => ({
      rule,
      score: scoreKeywordMatches(incomingText, rule.triggerKeywords, rule.customerType),
    }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return b.rule.priority - a.rule.priority;
    });

  return scored[0]?.rule ?? null;
}

export interface GroundedKnowledgeContext {
  matchedRule: AutoReplyRule | null;
  matchedCatalog: CatalogItem[];
  promptBlock: string;
}

export function buildKnowledgePromptContext(
  incomingText: string,
  knowledge: CompanyKnowledgeBase
): GroundedKnowledgeContext {
  const matchedRule = findMatchingCustomerRule(incomingText, knowledge.rules);
  const matchedCatalog = findMatchingCatalogItems(incomingText, knowledge.catalog, 4);
  const allActiveCatalog = knowledge.catalog.filter((c) => c.active).slice(0, 12);

  const lines: string[] = [];

  if (knowledge.businessNotes.trim()) {
    lines.push(`Owner Business Notes & Policies:\n${knowledge.businessNotes.trim()}`);
  }

  if (matchedRule) {
    lines.push(
      [
        `MATCHED CUSTOMER RULE (Highest Priority — Follow Carefully):`,
        `- Customer Type: ${matchedRule.customerType}`,
        `- Handling Instruction: ${matchedRule.instruction}`,
        matchedRule.replyTemplate.trim()
          ? `- Reference Answer Template (adapt naturally to customer's question & language): ${matchedRule.replyTemplate.trim()}`
          : '',
      ]
        .filter(Boolean)
        .join('\n')
    );
  }

  if (matchedCatalog.length > 0) {
    lines.push(
      'MATCHED PRODUCTS / SERVICES FOR THIS QUESTION:\n' +
        matchedCatalog
          .map(
            (c) =>
              `- [${c.kind.toUpperCase()}] ${c.name} | Price: ${c.priceRange || 'On request'} | Details: ${c.details}`
          )
          .join('\n')
    );
  }

  if (allActiveCatalog.length > 0) {
    lines.push(
      'COMPLETE ACTIVE PRODUCT & SERVICE CATALOG:\n' +
        allActiveCatalog
          .map(
            (c) =>
              `- [${c.kind.toUpperCase()}] ${c.name} (${c.priceRange || 'Custom quote'}): ${c.details}`
          )
          .join('\n')
    );
  }

  const otherRules = knowledge.rules
    .filter((r) => r.active && r.id !== matchedRule?.id)
    .slice(0, 6);
  if (otherRules.length > 0) {
    lines.push(
      'OTHER CUSTOMER SCENARIO RULES:\n' +
        otherRules.map((r) => `- ${r.customerType}: ${r.instruction}`).join('\n')
    );
  }

  return {
    matchedRule,
    matchedCatalog,
    promptBlock: lines.join('\n\n'),
  };
}
