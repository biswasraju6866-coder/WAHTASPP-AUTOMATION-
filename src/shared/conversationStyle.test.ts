import test from 'node:test';
import assert from 'node:assert/strict';
import { hasOngoingConversation, stripRepeatedGreeting } from './conversationStyle';

test('hasOngoingConversation detects whether business already replied in the thread', () => {
  assert.equal(hasOngoingConversation(undefined), false);
  assert.equal(hasOngoingConversation([]), false);
  assert.equal(hasOngoingConversation([{ fromMe: false, text: 'Hello' }]), false);
  assert.equal(
    hasOngoingConversation([
      { fromMe: false, text: 'Hello' },
      { fromMe: true, text: 'নমস্কার! কীভাবে সাহায্য করতে পারি?' },
    ]),
    true
  );
});

test('stripRepeatedGreeting preserves greeting on first message but removes it on ongoing chats', () => {
  const bnFirst = 'নমস্কার! BISWAZ INTERIOR & HOME PLAN-এ স্বাগতম। আপনার জমির মাপ জানাবেন?';
  // First message: keep greeting intact!
  assert.equal(stripRepeatedGreeting(bnFirst, false), bnFirst);

  // Ongoing chat: strip both "নমস্কার!" and "BISWAZ ... স্বাগতম।"
  assert.equal(
    stripRepeatedGreeting(bnFirst, true),
    'আপনার জমির মাপ জানাবেন?'
  );

  // Ongoing chat with name & honorific
  assert.equal(
    stripRepeatedGreeting('নমস্কার রাজু দা! আমাদের অফিস আনন্দপল্লী, করিমপুরে।', true),
    'আমাদের অফিস আনন্দপল্লী, করিমপুরে।'
  );

  // Ongoing English chat
  assert.equal(
    stripRepeatedGreeting('Hello Sir, you can call us directly at +91 7001537834.', true),
    'You can call us directly at +91 7001537834.'
  );

  // Ongoing Hindi chat
  assert.equal(
    stripRepeatedGreeting('नमस्ते जी! हमारा मेन ऑफिस आनंदपल्ली, करीमपुर में है।', true),
    'हमारा मेन ऑफिस आनंदपल्ली, करीमपुर में है।'
  );

  // Never empties a reply if there's no body after greeting
  assert.equal(stripRepeatedGreeting('নমস্কার!', true), 'নমস্কার!');
});
