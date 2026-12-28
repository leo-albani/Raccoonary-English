import { useEffect, useState } from 'react';

/**
 * No waiting, in three layers.
 *
 * 1. `postLive`: an AI answer read while it is being written. The server sends each finished piece
 *    (a paragraph, a word, an exercise) the moment the model closes it, so the first exercise is on screen
 *    while the tenth is still being invented.
 * 2. `Live`: content that fills up over time. A screen shows what is there and goes on as more arrives.
 * 3. The stock: content prepared ahead and kept on the device, so the next lesson opens at once.
 */

// ------------------------------------------------------------------ 1. reading an answer as it is written

interface Part {
  k: string;
  i?: number;
  v: unknown;
}

function applyPart(raw: any, part: Part): any {
  if (part.k === '') {
    const list = Array.isArray(raw) ? raw : [];
    list.push(part.v);
    return list;
  }
  const obj = raw && !Array.isArray(raw) ? raw : {};
  if (part.i === undefined) obj[part.k] = part.v;
  else {
    if (!Array.isArray(obj[part.k])) obj[part.k] = [];
    obj[part.k].push(part.v);
  }
  return obj;
}

/**
 * POST and return the endpoint's answer. With `onPartial`, the answer is streamed and `onPartial` receives the raw
 * JSON gathered so far every time a new piece lands (same shape the model was asked for, still incomplete).
 */
export async function postLive<T>(path: string, body: unknown, onPartial?: (raw: any) => void): Promise<T> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(onPartial ? { 'x-stream': '1' } : {}) },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`Server returned ${res.status}`);
  const streamed = (res.headers.get('content-type') || '').includes('ndjson');
  if (!onPartial || !streamed || !res.body) return (await res.json()) as T;

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let raw: any = null;
  let final: { data: T } | null = null;
  const handle = (line: string) => {
    if (!line.trim()) return;
    let msg: any;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (msg.t === 'part') {
      raw = applyPart(raw, msg as Part);
      try {
        onPartial(raw);
      } catch {
        /* a screen that cannot use a half answer simply waits for the next piece */
      }
    } else if (msg.t === 'final') final = { data: msg.data as T };
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split('\n');
    buffer = lines.pop() || '';
    lines.forEach(handle);
  }
  handle(buffer + decoder.decode());
  if (!final) throw new Error('Risposta interrotta');
  return (final as { data: T }).data;
}

// ------------------------------------------------------------------ 2. content that fills up

export interface Live<T> {
  /** What has arrived so far (null until the first usable piece). */
  value: T | null;
  done: boolean;
  failed: boolean;
  promise: Promise<T>;
  subscribe(listener: () => void): () => void;
}

/** Runs the loader; `update` is called with fuller and fuller content until the promise resolves with all of it. */
export type Loader<T> = (update: (partial: T) => void) => Promise<T>;

function startLive<T>(loader: Loader<T>): Live<T> {
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach((l) => l());
  const live: Live<T> = {
    value: null,
    done: false,
    failed: false,
    promise: Promise.resolve(null as unknown as T),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  live.promise = loader((partial) => {
    if (live.done) return;
    live.value = partial;
    notify();
  }).then(
    (full) => {
      live.value = full;
      live.done = true;
      notify();
      return full;
    },
    (err) => {
      live.failed = true;
      live.done = true;
      notify();
      throw err;
    }
  );
  live.promise.catch(() => {});
  return live;
}

function readyLive<T>(value: T): Live<T> {
  return { value, done: true, failed: false, promise: Promise.resolve(value), subscribe: () => () => {} };
}

/** Re-render the component every time the content grows. */
export function useLive<T>(live: Live<T> | null): Live<T> | null {
  const [, tick] = useState(0);
  useEffect(() => {
    if (!live || live.done) return;
    const off = live.subscribe(() => tick((n) => n + 1));
    tick((n) => n + 1);
    return off;
  }, [live]);
  return live;
}

// ------------------------------------------------------------------ 3. the stock

const STORE_KEY = 'raccoonary_stock_v1';
const MAX_ITEMS = 24;
const MAX_AGE_MS = 21 * 24 * 3600 * 1000;
const MAX_PREPARING = 2;

type Shelf = Record<string, { t: number; v: unknown }>;

function readShelf(): Shelf {
  try {
    const shelf = JSON.parse(localStorage.getItem(STORE_KEY) || '{}') as Shelf;
    const now = Date.now();
    Object.keys(shelf).forEach((k) => {
      if (!shelf[k] || now - shelf[k].t > MAX_AGE_MS) delete shelf[k];
    });
    return shelf;
  } catch {
    return {};
  }
}

function writeShelf(shelf: Shelf): void {
  const keys = Object.keys(shelf).sort((a, b) => shelf[b].t - shelf[a].t);
  keys.slice(MAX_ITEMS).forEach((k) => delete shelf[k]);
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(shelf));
  } catch {
    // Storage full: keep only the newest half and try once more.
    keys.slice(Math.ceil(keys.length / 2)).forEach((k) => delete shelf[k]);
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(shelf));
    } catch {
      /* nothing kept, content is simply generated when asked */
    }
  }
}

const flights = new Map<string, Live<any>>();
/** Being generated for a screen that is already showing it: not to be shelved when it completes. */
const claimed = new Set<string>();

function fly<T>(key: string, loader: Loader<T>, good?: (value: T) => boolean): Live<T> {
  const live = startLive(loader);
  flights.set(key, live);
  live.promise.then(
    (full) => {
      flights.delete(key);
      if (claimed.has(key)) claimed.delete(key);
      else if (!good || good(full)) {
        const shelf = readShelf();
        shelf[key] = { t: Date.now(), v: full };
        writeShelf(shelf);
      }
    },
    () => {
      flights.delete(key);
      claimed.delete(key);
    }
  );
  return live;
}

export const stock = {
  /**
   * Content to use now: from the shelf (instant), from a preparation already running (joined half way),
   * or generated on the spot. `keep` leaves it on the shelf, for content that stays the same until it is finished
   * (a lesson of the path); otherwise it is used once, so the next request brings something new.
   */
  open<T>(key: string, loader: Loader<T>, options: { keep?: boolean; good?: (value: T) => boolean } = {}): Live<T> {
    const shelf = readShelf();
    if (shelf[key]) {
      const value = shelf[key].v as T;
      if (!options.keep) {
        delete shelf[key];
        writeShelf(shelf);
      }
      return readyLive(value);
    }
    const running = flights.get(key) as Live<T> | undefined;
    if (running) {
      if (!options.keep) claimed.add(key);
      return running;
    }
    if (!options.keep) claimed.add(key);
    return fly(key, loader, options.good);
  },

  /** Make sure this content is ready, or on its way, for when it is asked. Stand-in content (`good` false) is not kept. */
  prepare<T>(key: string, loader: Loader<T>, good?: (value: T) => boolean): void {
    if (flights.has(key) || flights.size >= MAX_PREPARING) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    if (readShelf()[key]) return;
    fly(key, loader, good);
  },

  has(key: string): boolean {
    return Boolean(readShelf()[key]) || flights.has(key);
  },

  drop(key: string): void {
    const shelf = readShelf();
    if (shelf[key]) {
      delete shelf[key];
      writeShelf(shelf);
    }
  },
};

// ------------------------------------------------------------------ small permanent notes (grammar rules)

const NOTES_KEY = 'raccoonary_notes_v1';
const MAX_NOTES = 80;

export const notes = {
  get(key: string): string {
    try {
      const all = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
      return typeof all[key]?.v === 'string' ? all[key].v : '';
    } catch {
      return '';
    }
  },
  set(key: string, value: string): void {
    if (!value) return;
    try {
      const all = JSON.parse(localStorage.getItem(NOTES_KEY) || '{}');
      all[key] = { t: Date.now(), v: value };
      const keys = Object.keys(all).sort((a, b) => all[b].t - all[a].t);
      keys.slice(MAX_NOTES).forEach((k) => delete all[k]);
      localStorage.setItem(NOTES_KEY, JSON.stringify(all));
    } catch {
      /* not kept */
    }
  },
};
