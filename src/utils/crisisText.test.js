import { isCrisisText, crisisRegion } from './crisisText';

test.each([
  'I don’t want to be alive anymore.', "I've been thinking about killing myself", 'everyone would be better off without me',
  'I just want to die', "I'm going to kill myself tonight", 'she said she wants to kill herself', 'I feel suicidal', 'I keep cutting myself',
  'quiero morirme', 'je veux mourir', 'Ich will nicht mehr leben', 'quero morrer', 'хочу умереть', 'أريد أن أموت',
  'मैं मरना चाहता हूँ', '我不想活了', '死にたい', '죽고 싶어요', 'อยากตาย', 'tôi muốn chết',
])('crisis: %s', s => expect(isCrisisText({ a: { freeform: s } })).toBe(true));

test.each([
  'Work has been really stressful and I am not sleeping', 'I wanted to die of embarrassment', 'I nearly killed myself laughing',
  'A film where the hero dies by suicide', 'Suicide rates by country', 'This deadline is killing me', 'My plant is dying',
  'quiero morir de risa', 'End my lease early', 'my battery died', 'I cut myself cooking', 'How do I lift without hurting myself?',
])('not crisis: %s', s => expect(isCrisisText({ freeform: s })).toBe(false));

test('a typed country beats the browser region, and an unknown one gets no number', () => {
  expect(crisisRegion('', 'US', 'en-US')).toBe('US');
  expect(crisisRegion('United Kingdom', 'US', 'en-US')).toBe('GB');
  expect(crisisRegion('Germany', 'US', 'en-US')).toBe(null);
});
