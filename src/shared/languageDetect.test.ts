import test from 'node:test';
import assert from 'node:assert/strict';
import { detectCustomerLanguage, resolveReplyLanguage } from './languageDetect';

test('detects Bengali script and Romanized Banglish accurately', () => {
  assert.equal(detectCustomerLanguage('দাদা ১২০০ স্কয়ার ফিট বাড়ির নকশা করতে কত লাগবে?'), 'Bengali');
  assert.equal(detectCustomerLanguage('Dada 3D plan aar interior design koto taka lagbe?'), 'Bengali');
  assert.equal(detectCustomerLanguage('Rat 9 pm'), 'Bengali');
});

test('detects Hindi Devanagari and Romanized Hinglish accurately', () => {
  assert.equal(detectCustomerLanguage('भाई 2BHK इंटीरियर डिजाइन का रेट कितना है?'), 'Hindi');
  assert.equal(detectCustomerLanguage('Bhaiya Italian marble kitna rupaye sq ft hai?'), 'Hindi');
});

test('detects clean English accurately', () => {
  assert.equal(detectCustomerLanguage('Hello, can you share your interior design pricing and portfolio?'), 'English');
  assert.equal(detectCustomerLanguage('What are your evening gym batch timings?'), 'English');
});

test('falls back to previous customer messages for short ambiguous replies like Ok or Yes', () => {
  assert.equal(
    detectCustomerLanguage('Ok', ['Dada modular kitchen er rate koto?']),
    'Bengali'
  );
  assert.equal(
    detectCustomerLanguage('Yes sir', ['Bhaiya Dubai job ke liye kya documents chahiye?']),
    'Hindi'
  );
  assert.equal(
    detectCustomerLanguage('Yes', ['Hi, looking for a 3D house plan']),
    'English'
  );
});

test('resolveReplyLanguage respects explicit language and auto-detects when Auto or omitted', () => {
  assert.deepEqual(
    resolveReplyLanguage('Auto', 'Hello, what is the fee?'),
    { effectiveLanguage: 'English', isAuto: true }
  );
  assert.deepEqual(
    resolveReplyLanguage(undefined, 'ভাইয়া রেট কত?'),
    { effectiveLanguage: 'Bengali', isAuto: true }
  );
  assert.deepEqual(
    resolveReplyLanguage('Hindi', 'Hello, what is the fee?'),
    { effectiveLanguage: 'Hindi', isAuto: false }
  );
});
