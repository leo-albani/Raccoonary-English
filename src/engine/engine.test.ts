import test from 'node:test';
import assert from 'node:assert/strict';
import { VocabItem } from '../types';
import { gradeTyped, acceptedAnswers } from './checkAnswer';
import { collectCandidates, pickDistractors, viewOf, guessPos } from './distractors';
import { buildQueue, buildVocabExercise, findCloze, planKind, requeue, Card } from './session';
import { editDistance, makeRng, splitAlternatives, primaryGloss } from './text';

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

function word(id: string, term: string, translation: string, example = '', extra: Partial<VocabItem> = {}): VocabItem {
  return {
    id, term, translation, sourceLang: 'en', targetLang: 'it', synonyms: [], exampleSource: example, exampleTranslation: '',
    origin: 'import', originDetail: 'B1', createdAt: NOW - 10 * DAY, lastReviewedAt: null, box: 1, nextReviewAt: NOW - DAY,
    correctStreak: 0, wrongCount: 0, ...extra,
  };
}

const TANA: VocabItem[] = [
  word('1', 'thorough', 'accurato, scrupoloso', 'She did a thorough job on the report.'),
  word('2', 'to overlook', 'trascurare, non notare', 'He overlooked an important detail.'),
  word('3', 'reliable', 'affidabile', 'My car is old but reliable.'),
  word('4', 'sensible', 'ragionevole, assennato', "That's a sensible decision."),
  word('5', 'to borrow', 'prendere in prestito', 'Can I borrow your pen?'),
  word('6', 'library', 'biblioteca', 'I study at the library.'),
  word('7', 'eventually', 'alla fine', 'Eventually he found the keys.'),
  word('8', 'to rise', 'sorgere, salire', 'Prices rise every year.', { tipoVerbo: 'irregolare', formeVerbali: { presente: 'rise', traduzionePresente: '', passato: 'rose', traduzionePassato: '', participio: 'risen', traduzioneParticipio: '' } }),
];

test('alternatives and gloss', () => {
  assert.deepEqual(splitAlternatives('accurato, scrupoloso'), ['accurato', 'scrupoloso']);
  assert.deepEqual(splitAlternatives('programma / orario (di lavoro)'), ['programma', 'orario']);
  assert.equal(primaryGloss('sensibile (alle critiche), delicato'), 'sensibile');
  assert.equal(editDistance('recieve', 'receive'), 1);
});

test('typed answers are graded locally', () => {
  const acc = acceptedAnswers('accurato, scrupoloso');
  assert.equal(gradeTyped('Scrupoloso', acc, true).verdict, 'correct');
  assert.equal(gradeTyped('acurato', acc, true).verdict, 'typo');
  assert.equal(gradeTyped('preciso', acc, true).verdict, 'unsure');
  assert.equal(gradeTyped('preciso', acc, false).verdict, 'wrong');
  const en = acceptedAnswers('to rely on');
  assert.equal(gradeTyped('rely on', en).verdict, 'correct');
  assert.equal(gradeTyped('relly on', en).verdict, 'typo');
  assert.equal(gradeTyped('cat', acceptedAnswers('car')).verdict, 'wrong', 'short words get no typo allowance');
});

test('part of speech guess', () => {
  assert.equal(guessPos('to borrow', 'prendere in prestito'), 'verb');
  assert.equal(guessPos('eventually', 'alla fine'), 'adverb');
  assert.equal(guessPos('friendly', 'amichevole'), 'other');
});

test('wrong answers are confusable and never a second right answer', () => {
  const views = TANA.map((v) => viewOf(v));
  const cases: Array<[string, 'native' | 'foreign', string[]]> = [
    ['4', 'native', ['sensibile']], // the false friend must be offered for "sensible"
    ['1', 'foreign', ['through', 'though', 'thought', 'tough']],
    ['5', 'foreign', ['to lend', 'to owe', 'to rent']],
    ['6', 'native', ['libreria']],
    ['7', 'native', ['in realtà', 'attualmente', 'tra poco', 'forse']],
  ];
  for (const [id, side, mustContainOneOf] of cases) {
    const target = views.find((v) => v.id === id)!;
    const cands = collectCandidates(target, { tana: views });
    for (let seed = 1; seed <= 20; seed++) {
      const picks = pickDistractors(target, cands, side, { rng: makeRng(seed) });
      assert.equal(picks.length, 3);
      assert.equal(new Set(picks.map((p) => p.toLowerCase())).size, 3, 'no duplicates');
      const ok = picks.some((p) => mustContainOneOf.includes(p));
      assert.ok(ok, `${target.foreign} (${side}) seed ${seed}: got ${picks.join(' | ')}`);
      const right = side === 'native' ? splitAlternatives(target.native) : [target.foreign];
      picks.forEach((p) => assert.ok(!right.includes(p), `${p} is a right answer`));
    }
  }
});

test('verbs get verbs as wrong answers', () => {
  const views = TANA.map((v) => viewOf(v));
  const target = views.find((v) => v.id === '2')!;
  const cands = collectCandidates(target, { tana: views });
  for (let seed = 1; seed <= 20; seed++) {
    const picks = pickDistractors(target, cands, 'foreign', { rng: makeRng(seed) });
    picks.forEach((p) => assert.ok(p.startsWith('to '), `non-verb offered for a verb: ${p}`));
  }
});

test('AI traps take priority and synonyms are excluded', () => {
  const item = word('9', 'big', 'grande', '', { synonyms: ['grosso'] });
  const target = viewOf(item);
  const cands = collectCandidates(target, {
    ai: [{ term: 'bag', translation: 'borsa' }, { term: 'large', translation: 'grosso' }, { term: 'bug', translation: 'insetto' }, { term: 'beg', translation: 'supplicare' }],
    tana: TANA.map((v) => viewOf(v)),
  });
  const picks = pickDistractors(target, cands, 'native', { rng: makeRng(3) });
  assert.ok(!picks.includes('grosso'), 'a synonym of the answer must never be a wrong option');
  assert.ok(picks.includes('borsa') && picks.includes('insetto'));
});

test('repeated sessions vary the wrong answers', () => {
  const views = TANA.map((v) => viewOf(v));
  const target = views.find((v) => v.id === '3')!;
  const cands = collectCandidates(target, { tana: views });
  const used = new Map<string, number>();
  const a = pickDistractors(target, cands, 'native', { rng: makeRng(1), usedCounts: used });
  const b = pickDistractors(target, cands, 'native', { rng: makeRng(1), usedCounts: used });
  assert.notDeepEqual(a, b);
});

test('cloze finds inflected and irregular forms', () => {
  assert.deepEqual(findCloze('to overlook', 'He overlooked an important detail.'), { before: 'He ', gap: 'overlooked', after: ' an important detail.' });
  assert.equal(findCloze('to rely on', 'You can rely on me.')?.gap, 'rely on');
  assert.equal(findCloze('to rise', 'The sun rose at six.', ['rose', 'risen'])?.gap, 'rose');
  assert.equal(findCloze('over', 'He overlooked it.'), null, 'no match inside a longer word');
  assert.equal(findCloze('to achieve', 'She achieved her goal.')?.gap, 'achieved');
});

test('format follows the box', () => {
  const ctx = { rng: makeRng(7), canSpeak: true, nativeLang: 'it' };
  for (let i = 0; i < 30; i++) {
    assert.equal(planKind({ ...TANA[0], box: 1 }, ctx).kind, 'choose_meaning');
    assert.equal(planKind({ ...TANA[0], box: 5 }, ctx).kind, 'type_word');
    assert.ok(['choose_word', 'cloze_choice', 'type_meaning'].includes(planKind({ ...TANA[0], box: 2 }, ctx).kind));
    assert.ok(['cloze_type', 'listen_type', 'type_meaning'].includes(planKind({ ...TANA[0], box: 3 }, ctx).kind));
  }
});

test('only due words are scheduled; practice never promotes words that are not due', () => {
  const vocab = TANA.map((v, i) => ({ ...v, nextReviewAt: i < 3 ? NOW - DAY : NOW + 5 * DAY }));
  const ctx = { rng: makeRng(1), canSpeak: false, nativeLang: 'it' };
  const q = buildQueue({ vocab, errors: [], mode: 'all', size: 20, now: NOW, ctx });
  assert.equal(q.length, 3);
  assert.ok(q.every((c) => !c.practice));
  const p = buildQueue({ vocab, errors: [], mode: 'practice', size: 20, now: NOW, ctx });
  assert.equal(p.length, 8);
  assert.equal(p.filter((c) => c.practice).length, 5);
});

test('a missed card comes back three questions later in an easier format', () => {
  const q: Card[] = Array.from({ length: 6 }, (_, i) => ({ key: `v_${i}_0`, source: 'vocab', itemId: String(i), kind: 'type_word', attempt: 0, practice: false }));
  const next = requeue(q, 0, q[0]);
  assert.equal(next.length, 7);
  assert.equal(next[4].itemId, '0');
  assert.equal(next[4].attempt, 1);
  assert.equal(next[4].kind, 'choose_meaning');
});

test('exercises are well formed', () => {
  const tana = TANA.map((v) => viewOf(v));
  const ctx = { nativeLang: 'it', tana, rng: makeRng(5), usedCounts: new Map(), canSpeak: true, useBank: true, nativeName: 'italiano', foreignName: 'inglese' };
  const kinds = ['choose_meaning', 'choose_word', 'cloze_choice', 'cloze_type', 'listen_type', 'type_word', 'type_meaning'] as const;
  for (const item of TANA) for (const kind of kinds) {
    const ex = buildVocabExercise({ key: 'k', source: 'vocab', itemId: item.id, kind, attempt: 0, practice: false }, item, ctx);
    assert.ok(ex.answer && ex.accepted.length > 0);
    if (ex.options) {
      assert.equal(ex.options.length, 4);
      assert.equal(ex.options.filter((o) => o === ex.answer).length, 1, `${item.term}/${kind}: ${ex.options.join('|')}`);
    }
    if (ex.sentence) assert.ok(!(ex.sentence.before + ex.sentence.after).toLowerCase().includes(ex.answer.toLowerCase()));
  }
  const verb = buildVocabExercise({ key: 'k', source: 'vocab', itemId: '8', kind: 'verb_form', verbForm: 'passato', attempt: 0, practice: false }, TANA[7], ctx);
  assert.equal(verb.answer, 'rose');
});

import { gradeSentence, normalizeSentence, sameSentence } from './gradeSentence';

test('grammar answers: contractions count, endings matter', () => {
  assert.equal(normalizeSentence("I don't know."), 'i do not know');
  assert.equal(gradeSentence('do not', ["don't"]).verdict, 'correct');
  assert.equal(gradeSentence("She's working", ['She is working']).verdict, 'correct');
  assert.equal(gradeSentence('Have been', ['have been']).verdict, 'correct');
  assert.equal(gradeSentence('watches', ['watched']).verdict, 'wrong', 'a wrong ending is the mistake being tested');
  assert.equal(gradeSentence('go', ['goes']).verdict, 'wrong');
  assert.equal(gradeSentence('recieved', ['received']).verdict, 'almost');
  assert.equal(gradeSentence('writen', ['written']).verdict, 'almost');
  assert.equal(gradeSentence('has went', ['has gone', 'had gone']).verdict, 'wrong');
  assert.equal(gradeSentence('had gone', ['has gone', 'had gone']).verdict, 'correct');
  assert.ok(sameSentence('I went to the cinema yesterday', 'I went to the cinema yesterday.'));
  assert.ok(!sameSentence('Yesterday I went to the cinema', 'I went to the cinema yesterday.'));
});

// ---------------------------------------------------------------- JSON read while it is being written
import { JsonParts } from '../../api/index';

const feed = (text: string, chunk: number) => {
  const out: Array<{ k: string; i?: number; v: unknown }> = [];
  const parts = new JsonParts((p) => out.push(p));
  for (let i = 0; i < text.length; i += chunk) parts.push(text.slice(i, i + chunk));
  return out;
};

test('JsonParts: values and array elements come out as soon as they are complete', () => {
  const doc = {
    theory: 'Use "have" + past participle.\n- yes {really} [ok]',
    count: 3,
    done: false,
    exercises: [{ q: 'She ___ here.', options: ['is', 'are'], nested: { a: [1, 2] } }, { q: 'a "quoted" \\ one' }],
    paragraphs: ['One, two.', 'Three ] four }'],
    dialogue: { title: 'x', questions: [{ id: 1 }] },
  };
  for (const text of [JSON.stringify(doc), JSON.stringify(doc, null, 2), '```json\n' + JSON.stringify(doc) + '\n```']) {
    for (const chunk of [1, 3, 7, 1000]) {
      const out = feed(text, chunk);
      assert.deepEqual(out, [
        { k: 'theory', v: doc.theory },
        { k: 'count', v: 3 },
        { k: 'done', v: false },
        { k: 'exercises', i: 0, v: doc.exercises[0] },
        { k: 'exercises', i: 1, v: doc.exercises[1] },
        { k: 'paragraphs', i: 0, v: 'One, two.' },
        { k: 'paragraphs', i: 1, v: 'Three ] four }' },
        { k: 'dialogue', v: doc.dialogue },
      ]);
    }
  }
});

test('JsonParts: an array at the root, and an answer cut short', () => {
  const list = [{ termine: 'bill', traduzione: 'conto' }, { termine: 'tip', traduzione: 'mancia' }, 7, 'x'];
  assert.deepEqual(feed(JSON.stringify(list), 2), list.map((v, i) => ({ k: '', i, v })));
  const cut = JSON.stringify({ items: [{ a: 1 }, { a: 2 }, { a: 3 }] }).slice(0, 28);
  assert.deepEqual(feed(cut, 4), [{ k: 'items', i: 0, v: { a: 1 } }, { k: 'items', i: 1, v: { a: 2 } }]);
});

// ---------------------------------------------------------------- lists pasted by hand, milestones
import { parseSimpleList } from '../services/simpleList';
import { ladders } from '../services/milestones';

test('parseSimpleList: one entry per line with any common separator', () => {
  const rows = parseSimpleList('to rely on = fare affidamento su\nthorough, accurato\nto book; prenotare\nbill\tconto\nstarter - antipasto');
  assert.deepEqual(rows.map((r) => [r.term, r.translation]), [
    ['to rely on', 'fare affidamento su'],
    ['thorough', 'accurato'],
    ['to book', 'prenotare'],
    ['bill', 'conto'],
    ['starter', 'antipasto'],
  ]);
  // A file with a header row and free prose are left to the other readers.
  assert.equal(parseSimpleList('term,translation\nbill,conto').length, 0);
  assert.equal(parseSimpleList('Yesterday I went to the market and bought some apples.\nThen I walked home.').length, 0);
});

test('ladders: reached steps, next step and progress towards it', () => {
  const word = (box: number) => ({ box }) as any;
  const views = ladders({
    user: { streakCount: 9, totalAcorns: 120 } as any,
    vocab: [...Array(30)].map((_, i) => word(i < 6 ? 5 : 1)),
    grammar: { a: { passed: true } as any, b: { passed: false } as any },
    stats: { totals: { right: 0, goalDays: 0 } } as any,
  });
  const by = Object.fromEntries(views.map((v) => [v.id, v]));
  assert.deepEqual(by.words.reached, [10]);
  assert.equal(by.words.next, 50);
  assert.equal(by.words.progress, 0.5);
  assert.deepEqual(by.streak.reached, [3, 7]);
  assert.equal(by.safe.value, 6);
  assert.equal(by.grammar.value, 1);
  assert.equal(by.right.next, 50);
});
