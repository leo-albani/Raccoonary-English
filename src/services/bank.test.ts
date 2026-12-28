import { test } from 'node:test';
import assert from 'node:assert/strict';

// The bank keeps its items in the browser's storage: a stand-in for it, before the bank is loaded.
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const print = (e: { q: string }) => e.q.toLowerCase().replace(/[^a-z]+/g, ' ').trim();
const KEY = 'grammar|en|B1|Test|it';

test('bank: keeps what is written, once, and serves it back', async () => {
  const { bank } = await import('./bank');
  const added = bank.add(KEY, [{ q: 'She ___ in Rome.' }, { q: 'They ___ yet.' }, { q: 'she ___ in rome' }], print, 80);
  assert.equal(added.length, 2, 'the same exercise written twice is kept once');
  assert.equal(bank.size(KEY), 2);
  assert.ok(bank.has(added[0].data.id));
  const again = bank.add(KEY, [{ q: 'She ___ in Rome.' }], print, 80);
  assert.equal(again[0].data.id, added[0].data.id, 'written again later: the saved one is returned, nothing new is kept');
  assert.equal(bank.size(KEY), 2);
  assert.equal(bank.pick(KEY, 6).length, 2);
});

test('bank: a thumbs-down takes an exercise out, what was just seen rests', async () => {
  const { bank } = await import('./bank');
  const [a, b] = bank.pick(KEY, 6);
  bank.vote(a.id, 'down');
  assert.deepEqual(bank.pick(KEY, 6).map((i) => i.id), [b.id]);
  bank.result(b.id, true);
  assert.equal(bank.pick(KEY, 6).length, 0, 'answered right today: not proposed again for a couple of days');
  assert.equal(bank.pick(KEY, 6, -1).length, 1);
});

test('bank: two "it was right" on the same exercise set it aside', async () => {
  const { bank } = await import('./bank');
  const [c] = bank.add(KEY, [{ q: 'We ___ there twice.' }], print, 80);
  bank.doubt(c.data.id);
  assert.equal(bank.pick(KEY, 6, -1).some((i) => i.id === c.data.id), true);
  bank.doubt(c.data.id);
  assert.equal(bank.pick(KEY, 6, -1).some((i) => i.id === c.data.id), false);
});
