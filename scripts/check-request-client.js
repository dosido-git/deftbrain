// Who counts as a visitor (backend/lib/requestClient.js). One definition feeds
// both the beacon filter and the "test" label on model cost; ~5ms, $0.
const assert = require('assert');
const { isTestClient, isBackgroundCall } = require('../backend/lib/requestClient');
const BROWSER = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36';
const req = (headers, ip = '108.7.195.68') => {
  const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
  return { ip, headers: h, get: k => h[k.toLowerCase()] };
};
const page = { 'user-agent': BROWSER, origin: 'https://deftbrain.com' };
assert.strictEqual(isTestClient(req(page)), false, 'a visitor page call');
assert.strictEqual(isTestClient(req({ 'user-agent': BROWSER })), true, 'no Origin: a script wearing a browser UA');
assert.strictEqual(isTestClient(req({ 'user-agent': 'node' })), true, 'Node fetch');
assert.strictEqual(isTestClient(req({ ...page, 'x-db-test': '1' })), true, 'browser with metrics switched off');
assert.strictEqual(isTestClient(req({ ...page, 'user-agent': 'Mozilla/5.0 HeadlessChrome/131' })), true, 'headless browser');
assert.strictEqual(isTestClient(req(page, '3.5.140.2')), true, 'datacenter IP (AWS)');
assert.strictEqual(isBackgroundCall(req({ ...page, 'x-db-background': '1' })), true, 'warm-up');
assert.strictEqual(isBackgroundCall(req(page)), false, 'ordinary run');
console.log('✓ request-client: 8 cases');
