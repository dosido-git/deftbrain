import React from 'react';
import { createRoot } from 'react-dom/client';
import { flushSync } from 'react-dom';

const native = { removeChild: Node.prototype.removeChild, insertBefore: Node.prototype.insertBefore };
afterEach(() => Object.assign(Node.prototype, native));

// The shape of the submit button on most tool pages.
const Button = ({ loading }) => (
  <button>
    {loading ? <><span>🌀</span>Working</> : <><span>🌀</span> {'Explore'}</>}
    {!loading && <kbd>⌘↵</kbd>}
  </button>
);

// keep: the translator moves the original text into <font>; otherwise it discards it.
const translate = (el, keep) => [...el.childNodes].filter(n => n.nodeType === 3).forEach(n => {
  const font = document.createElement('font');
  n.replaceWith(font);
  if (keep) font.appendChild(n); else font.textContent = 'x';
});

const run = keep => {
  const host = document.createElement('div');
  const root = createRoot(host);
  flushSync(() => root.render(<Button loading={false} />));
  translate(host.firstChild, keep);
  flushSync(() => root.render(<Button loading />));
  translate(host.firstChild, keep);
  flushSync(() => root.render(<Button loading={false} />));
  return host.textContent;
};

test('without the guard, a translated button crashes React', () => {
  const quiet = jest.spyOn(console, 'error').mockImplementation(() => {});
  expect(() => run(false)).toThrow(/not a child|can not be found/);
  quiet.mockRestore();
});

test('with the guard, it keeps rendering', () => {
  jest.isolateModules(() => require('./domGuard'));
  expect(run(false)).toContain('Explore');
  expect(run(true)).toBe('🌀 Explore⌘↵');
});

test('real misuse still throws', () => {
  jest.isolateModules(() => require('./domGuard'));
  const el = document.createElement('div');
  expect(() => el.removeChild(null)).toThrow();
  expect(() => el.insertBefore(document.createElement('i'), {})).toThrow();
});
