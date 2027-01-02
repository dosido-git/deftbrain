import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { TextEncoder, TextDecoder } from 'util';
import { track } from './analytics';
import { useClaudeAPI } from '../hooks/useClaudeAPI';

jest.mock('../hooks/useLocale', () => ({ useLocale: () => ({ userLanguage: 'English', userLocale: 'en-US' }) }));
global.IS_REACT_ACT_ENVIRONMENT = true;
global.TextDecoder = TextDecoder;

let sent;
beforeEach(() => {
  sent = [];
  Object.defineProperty(window, 'screen', { configurable: true, value: { width: 1200, height: 800 } });
  navigator.sendBeacon = undefined;
  global.fetch = (url, o) => { sent.push(JSON.parse(o.body)); return Promise.resolve({}); };
});
const outcomes = () => sent.filter(e => /^tool_(run|complete|error|cancelled|render_error)$/.test(e.event))
  .map(e => e.event.slice(5) + (e.props.crashed ? ' crashed' : '') + (e.props.lostAnswer ? ' lost' : ''));

test('a crash cancels only an answer it cost', () => {
  ['run', 'render_error', 'render_error', 'complete'].forEach(e => track('tool_' + e));
  ['run', 'complete', 'render_error', 'render_error'].forEach(e => track('tool_' + e));
  ['run', 'complete'].forEach(e => track('tool_' + e));
  expect(outcomes()).toEqual(['run', 'render_error', 'render_error', 'complete crashed',
    'run', 'complete', 'render_error lost', 'render_error', 'run', 'complete']);
});

// frames, then the connection drops
const runWith = async (frames, opts) => {
  const beacon = global.fetch;
  const queue = frames.map(f => ({ done: false, value: new TextEncoder().encode(`data: ${JSON.stringify(f)}\n\n`) }));
  global.fetch = (url, o) => (url === '/api/events' ? beacon(url, o) : Promise.resolve({
    ok: true, status: 200, headers: { get: () => 'text/event-stream' },
    body: { getReader: () => ({ read: () => (queue.length ? Promise.resolve(queue.shift()) : Promise.reject(new Error('Load failed'))) }) },
  }));
  let api;
  const Tool = () => { api = useClaudeAPI(); return null; };
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Tool />)); // eslint-disable-line testing-library/no-unnecessary-act
  await act(async () => { await api.callToolEndpointProgressive('x', {}, opts).catch(() => {}); });
  act(() => root.unmount());
};

test('leaving during the check still counts as an answer, once', async () => {
  await runWith([{ draft: { a: 1 } }, { whole: true }]);
  expect(outcomes()).toEqual(['run', 'complete']);
});
test('leaving before the whole answer is in does not', async () => {
  await runWith([{ draft: { a: 1 } }]);
  expect(outcomes()).toEqual(['run', 'error']);
});
test('a caller that needs the checked answer waits for it', async () => {
  await runWith([{ draft: { a: 1 } }, { whole: true }], { requireComplete: true });
  expect(outcomes()).toEqual(['run', 'error']);
});
