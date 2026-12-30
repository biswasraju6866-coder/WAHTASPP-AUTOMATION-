import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildKnowledgePromptContext,
  findMatchingCatalogItems,
  findMatchingCustomerRule,
  parseKeywordList,
} from './knowledge';
import type { AutoReplyRule, CatalogItem, CompanyKnowledgeBase } from './types';

const sampleCatalog: CatalogItem[] = [
  {
    id: 'cat_1',
    companyId: 'biswaz-interior',
    kind: 'service',
    name: '3D Duplex Home Plan & Vastu Layout',
    priceRange: '₹12–₹18 per sq ft',
    details: 'Includes 2D Vastu floor plan, 3D front elevation, and 2 free revisions.',
    keywords: ['3d', 'home plan', 'elevation', 'duplex', 'vastu', 'floor plan'],
    active: true,
  },
  {
    id: 'cat_2',
    companyId: 'biswaz-interior',
    kind: 'product',
    name: 'Modular Kitchen & False Ceiling Package',
    priceRange: 'Starts ₹1.8 Lakh',
    details: 'Waterproof BWP plywood, Hettich soft-close hardware, 10-year warranty.',
    keywords: ['kitchen', 'modular', 'ceiling', 'interior'],
    active: true,
  },
  {
    id: 'cat_3',
    companyId: 'biswaz-interior',
    kind: 'service',
    name: 'Archived Landscape Service',
    priceRange: '₹50,000',
    details: 'Inactive test service',
    keywords: ['3d', 'duplex'],
    active: false,
  },
];

const sampleRules: AutoReplyRule[] = [
  {
    id: 'rule_1',
    companyId: 'biswaz-interior',
    customerType: 'Price & Budget Inquiry Customer',
    triggerKeywords: ['koto', 'price', 'rate', 'khoroch', 'cost', 'budget'],
    instruction: 'Share transparent per-sq-ft starting rate and ask for plot dimensions & facing.',
    replyTemplate: 'নমস্কার {name}, আমাদের 3D Home Plan ₹12/sq ft থেকে শুরু হয়। আপনার প্লটের মাপটা জানাবেন?',
    language: 'Bengali',
    priority: 10,
    active: true,
  },
  {
    id: 'rule_2',
    companyId: 'biswaz-interior',
    customerType: 'Site Visit Booking Customer',
    triggerKeywords: ['visit', 'address', 'showroom', 'dekhte', 'office'],
    instruction: 'Invite customer to book a site inspection or visit our Karimpur office.',
    replyTemplate: 'আপনি Karimpur অফিসে আসতে পারেন অথবা আপনার লোকেশন শেয়ার করুন, আমাদের ইঞ্জিনিয়ার ভিজিট করবেন।',
    language: 'Bengali',
    priority: 8,
    active: true,
  },
  {
    id: 'rule_3',
    companyId: 'biswaz-interior',
    customerType: 'Disabled Rule',
    triggerKeywords: ['koto', 'price'],
    instruction: 'Should never match while inactive.',
    replyTemplate: 'Inactive',
    language: 'Bengali',
    priority: 99,
    active: false,
  },
];

test('parseKeywordList splits commas/newlines and deduplicates case-insensitively', () => {
  assert.deepEqual(parseKeywordList('3D, home plan, 3d\nElevation; '), ['3D', 'home plan', 'Elevation']);
});

test('findMatchingCatalogItems matches active products and services by keywords and ignores inactive ones', () => {
  const matches = findMatchingCatalogItems('Dada 1200 sq ft duplex 3D home plan koto porbe?', sampleCatalog);
  assert.equal(matches.length, 1);
  assert.equal(matches[0].id, 'cat_1');

  const kitchenMatches = findMatchingCatalogItems('Modular kitchen package rate koto?', sampleCatalog);
  assert.equal(kitchenMatches[0].id, 'cat_2');
});

test('findMatchingCustomerRule selects highest-scoring active rule and ignores inactive rules', () => {
  const rule = findMatchingCustomerRule('Dada 3D plan korte koto khoroch porbe?', sampleRules);
  assert.ok(rule);
  assert.equal(rule.id, 'rule_1');

  const visitRule = findMatchingCustomerRule('Office address kothay? Site visit korte chai', sampleRules);
  assert.ok(visitRule);
  assert.equal(visitRule.id, 'rule_2');
});

test('buildKnowledgePromptContext includes matched rule, matched catalog prices, and business notes', () => {
  const kb: CompanyKnowledgeBase = {
    companyId: 'biswaz-interior',
    businessNotes: 'Office open 10 AM – 8 PM Mon-Sat in Karimpur.',
    catalog: sampleCatalog,
    rules: sampleRules,
  };

  const ctx = buildKnowledgePromptContext('Dada duplex 3D elevation koto khoroch?', kb);
  assert.equal(ctx.matchedRule?.id, 'rule_1');
  assert.equal(ctx.matchedCatalog[0]?.id, 'cat_1');
  assert.match(ctx.promptBlock, /MATCHED CUSTOMER RULE/);
  assert.match(ctx.promptBlock, /₹12–₹18 per sq ft/);
  assert.match(ctx.promptBlock, /Office open 10 AM/);
});
