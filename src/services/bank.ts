/** The shared copy lives elsewhere (see bankShared.ts): the bank itself only knows this much about it. */
export interface SharedBank {
  signedIn(): boolean;
  isCurator(): boolean;
  write(docId: string, data: Record<string, unknown>): void;
  bump(docId: string, itemId: string, field: 'up' | 'down' | 'doubt', retire: boolean): void;
  read(docId: string): Promise<Record<string, any> | null>;
}
let shared: SharedBank | null = null;
export const connectSharedBank = (backend: SharedBank): void => {
  shared = backend;
};

/**
 * The bank: every exercise, text and scenario the AI has written is kept, so the next session starts from what
 * already exists instead of from nothing. New material is generated only to make the bank grow, and less and less
 * as it fills up.
 *
 * - On the device: the items plus this learner's own history with each one (seen, right, wrong).
 * - Shared (signed-in learners): the same items and everybody's votes, one document per topic under
 *   `sharedContent`, so what one learner's session produced is there for the next learner.
 * - Quality: a thumbs-down, or repeated "it was right" on the same exercise, takes it out of circulation.
 */

export interface BankItem<T = any> {
  id: string;
  data: T;
  /** Normalised content, to recognise the same exercise written twice. */
  fp: string;
  at: number;
  up: number;
  down: number;
  doubt: number;
  retired?: boolean;
  // This learner, on this device
  seen: number;
  lastSeen: number;
  right: number;
  wrong: number;
  hidden?: boolean;
  voted?: 'up' | 'down';
}

type Shelf = Record<string, BankItem[]>;

const STORE = 'raccoonary_bank_v1';
const MAX_BYTES = 2_500_000;
const DAY = 86400000;

let shelf: Shelf | null = null;
const index = new Map<string, string>();
const refreshed = new Map<string, number>();

function hash(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

export const fingerprint = (...parts: Array<string | undefined>): string =>
  parts
    .map((p) => (p || '').toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, ' ').trim())
    .join('|');

function load(): Shelf {
  if (shelf) return shelf;
  try {
    shelf = JSON.parse(localStorage.getItem(STORE) || '{}') || {};
  } catch {
    shelf = {};
  }
  Object.entries(shelf!).forEach(([key, items]) => items.forEach((it) => index.set(it.id, key)));
  return shelf!;
}

function save(): void {
  if (!shelf) return;
  let text = JSON.stringify(shelf);
  // Too big for the device: the topics untouched for longest go first.
  while (text.length > MAX_BYTES) {
    const oldest = Object.keys(shelf).sort((a, b) => Math.max(0, ...shelf![a].map((i) => i.lastSeen || i.at)) - Math.max(0, ...shelf![b].map((i) => i.lastSeen || i.at)))[0];
    if (!oldest) break;
    shelf[oldest].forEach((it) => index.delete(it.id));
    delete shelf[oldest];
    text = JSON.stringify(shelf);
  }
  try {
    localStorage.setItem(STORE, text);
  } catch {
    /* kept in memory for this visit only */
  }
}

const find = (id: string): BankItem | null => {
  const key = index.get(id) || (load(), index.get(id));
  return key ? load()[key]?.find((it) => it.id === id) || null : null;
};

// ---------------------------------------------------------------- shared copy

const signedIn = () => Boolean(shared?.signedIn());
const sharedId = (key: string) => `bank~${key.replace(/[^\p{L}\p{N}]+/gu, '_').slice(0, 90)}~${hash(key)}`;
const clean = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

function pushItems(key: string, items: BankItem[]): void {
  if (!signedIn() || !items.length) return;
  const fields: Record<string, unknown> = {};
  items.forEach((it) => {
    fields[it.id] = { d: clean(it.data), fp: it.fp, at: it.at };
  });
  shared!.write(sharedId(key), { key, items: fields });
}

function pushCount(id: string, field: 'up' | 'down' | 'doubt', retire: boolean): void {
  const key = index.get(id);
  if (!key || !signedIn()) return;
  shared!.bump(sharedId(key), id, field, retire);
}

/** Bring in what other sessions and other learners have added or voted since the last look. */
async function refresh(key: string, maxAgeMs = 10 * 60000): Promise<void> {
  if (!signedIn() || Date.now() - (refreshed.get(key) || 0) < maxAgeMs) return;
  refreshed.set(key, Date.now());
  try {
    const found = await shared!.read(sharedId(key));
    if (!found) return;
    const remote = (found.items || {}) as Record<string, any>;
    const all = load();
    const mine = all[key] || (all[key] = []);
    Object.entries(remote).forEach(([id, r]) => {
      if (!r || r.d === undefined) return;
      const local = mine.find((it) => it.id === id);
      if (local) {
        local.up = Math.max(local.up, r.up || 0);
        local.down = Math.max(local.down, r.down || 0);
        local.doubt = Math.max(local.doubt, r.doubt || 0);
        local.retired = local.retired || Boolean(r.retired);
      } else {
        mine.push({ id, data: r.d, fp: r.fp || '', at: r.at || Date.now(), up: r.up || 0, down: r.down || 0, doubt: r.doubt || 0, retired: Boolean(r.retired), seen: 0, lastSeen: 0, right: 0, wrong: 0 });
        index.set(id, key);
      }
    });
    save();
  } catch {
    refreshed.delete(key);
  }
}

// ---------------------------------------------------------------- public

const usable = (it: BankItem) => !it.retired && !it.hidden;

export const bank = {
  refresh,

  has: (id: string): boolean => Boolean(find(id)),
  get: (id: string): BankItem | null => find(id),

  /** How many usable items a topic holds. */
  size: (key: string): number => (load()[key] || []).filter(usable).length,

  /** Texts of what is already there, to ask the AI for something different. */
  known: (key: string, describe: (data: any) => string, limit = 20): string[] =>
    (load()[key] || [])
      .slice(-limit)
      .map((it) => describe(it.data))
      .filter(Boolean),

  /**
   * Keep newly written items. Returns them as bank items (new or already known), in the same order, each with its
   * bank id written into `data.id` so the rest of the app can refer to it.
   */
  add<T>(key: string, datas: T[], print: (data: T) => string, cap = 60): BankItem<T & { id: string }>[] {
    const all = load();
    const items = all[key] || (all[key] = []);
    const fresh: BankItem[] = [];
    const out: BankItem<T & { id: string }>[] = [];
    datas.forEach((data) => {
      const fp = print(data);
      if (!fp.replace(/\|/g, '').trim()) return;
      let item = items.find((it) => it.fp === fp);
      if (!item) {
        const id = `b${hash(key)}${hash(fp)}`;
        item = { id, data: { ...(data as object), id }, fp, at: Date.now(), up: 0, down: 0, doubt: 0, seen: 0, lastSeen: 0, right: 0, wrong: 0 };
        items.push(item);
        index.set(id, key);
        fresh.push(item);
      }
      // The same exercise written twice in one batch is returned once.
      if (usable(item) && !out.includes(item as BankItem<T & { id: string }>)) out.push(item as BankItem<T & { id: string }>);
    });
    // Over the cap: the ones this learner knows best, and the oldest, make room.
    if (items.filter(usable).length > cap) {
      const spare = items.filter(usable).sort((a, b) => b.right - b.wrong - (a.right - a.wrong) || a.at - b.at);
      spare.slice(0, items.filter(usable).length - cap).forEach((it) => (it.hidden = true));
    }
    save();
    pushItems(key, fresh);
    return out;
  },

  /**
   * The best items to show now: never seen first, then the ones answered wrong, then the ones not seen for longest;
   * what was shown in the last `restDays` days is left to rest. A little chance keeps two sessions from being equal.
   */
  pick<T = any>(key: string, count: number, restDays = 2): BankItem<T>[] {
    const now = Date.now();
    const score = (it: BankItem) =>
      (it.seen === 0 ? 3 : 0) + (it.wrong > it.right ? 2 : 0) + Math.min(2, (now - it.lastSeen) / (15 * DAY)) + (it.up - it.down) * 0.75 - (it.right >= 2 && it.wrong === 0 ? 1.5 : 0) + Math.random() * 0.8;
    return (load()[key] || [])
      .filter((it) => usable(it) && (it.seen === 0 || now - it.lastSeen > restDays * DAY))
      .map((it) => ({ it, s: score(it) }))
      .sort((a, b) => b.s - a.s)
      .slice(0, count)
      .map((x) => x.it as BankItem<T>);
  },

  seen(id: string): void {
    const it = find(id);
    if (!it) return;
    it.seen += 1;
    it.lastSeen = Date.now();
    save();
  },

  result(id: string, right: boolean): void {
    const it = find(id);
    if (!it) return;
    it.seen += 1;
    it.lastSeen = Date.now();
    if (right) it.right += 1;
    else it.wrong += 1;
    save();
  },

  /** "It was right": the exercise marked a good answer wrong. Twice from the same learner and it is put aside. */
  doubt(id: string): void {
    const it = find(id);
    if (!it) return;
    it.doubt += 1;
    it.wrong = Math.max(0, it.wrong - 1);
    it.right += 1;
    if (it.doubt >= 2) it.hidden = true;
    save();
    pushCount(id, 'doubt', it.doubt >= 3);
  },

  vote(id: string, vote: 'up' | 'down'): void {
    const it = find(id);
    if (!it || it.voted) return;
    it.voted = vote;
    it[vote] += 1;
    if (vote === 'down') it.hidden = true;
    save();
    // The curator's thumbs-down removes it for everybody; anybody else's needs a second opinion.
    const retire = vote === 'down' && (Boolean(shared?.isCurator()) || (it.down >= 2 && it.down > it.up));
    pushCount(id, vote, retire);
  },
};
