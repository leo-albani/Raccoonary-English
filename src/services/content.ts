import { ReadingText, ScenarioContent } from '../types';
import { SEED_SCENARIOS } from '../data/scenarioSeeds';
import {
  generateCheckpointQuestions,
  generateGrammarLesson,
  generateMiniTestQuestions,
  generateReadingText,
  generateScenarioContent,
  generateSuggestedVocab,
  GrammarLesson,
  SuggestedWord,
} from './gemini';
import { Live, Loader, notes, stock } from './live';
import './bankShared';
import { bank, fingerprint } from './bank';
import { Exercise } from '../types';

/**
 * Every kind of generated content, with the name it has on the shelf and the way to make it.
 * Screens `open` it (shelf, running preparation or generated now, always progressively);
 * anything that knows what the learner will do next `prepare`s it.
 */

export interface Langs {
  targetLang: string;
  nativeLang: string;
  targetName: string;
  nativeName: string;
}

export interface Content<T> {
  key: string;
  load: Loader<T>;
  /** False for stand-in content that must not be kept for later. */
  good: (value: T) => boolean;
}

export const openContent = <T,>(c: Content<T>, keep = false): Live<T> => stock.open(c.key, c.load, { keep, good: c.good });
export const prepareContent = <T,>(c: Content<T>): void => stock.prepare(c.key, c.load, c.good);

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Topics are banked per pair of languages: the explanations are written in the learner's own. */
const bankKey = (contentKey: string, l: Langs) => `${contentKey}|${l.nativeLang}`;
const exercisePrint = (ex: any) => fingerprint(ex?.domanda || ex?.question, ex?.rispostaCorretta || ex?.correctAnswer || ex?.correctSentence);

/** Before deciding what to generate, see what other sessions left in the shared bank (briefly, and only if the device has nothing). */
const warm = (key: string): Promise<void> => {
  const pull = bank.refresh(key);
  return bank.size(key) === 0 ? Promise.race([pull, sleep(1200)]) : Promise.resolve();
};

export function readingContent(level: string, genre: string, l: Langs): Content<ReadingText> {
  const key = `reading|${l.targetLang}|${level}|${genre}`;
  const bkey = bankKey(key, l);
  const print = (t: ReadingText) => fingerprint(t.title, (t.paragraphs || [])[0]?.slice(0, 60));
  const good = (t: ReadingText) => (t.paragraphs || []).filter(Boolean).length >= 2 && (t.domande || []).length >= 1;
  const write = (update?: (t: ReadingText) => void) => generateReadingText(level, genre, l.targetLang, l.nativeLang, l.targetName, l.nativeName, update);
  return {
    key,
    load: async (update) => {
      await warm(bkey);
      // A text not read for two weeks is as good as new, and it is there at once.
      const [saved] = bank.pick<ReadingText>(bkey, 1, 14);
      if (saved) {
        bank.seen(saved.id);
        // Until the shelf of this topic is full, every reading also orders a new text for next time.
        if (bank.size(bkey) < 6) write().then((t) => good(t) && bank.add(bkey, [t], print, 12)).catch(() => {});
        return saved.data;
      }
      const full = await write(update);
      if (!good(full)) return full;
      const [item] = bank.add(bkey, [full], print, 12);
      if (item) bank.seen(item.id);
      return item ? item.data : full;
    },
    good,
  };
}

const SESSION = 10;
const FROM_BANK = 6;
const BANK_FULL = 40;

export function grammarContent(topicName: string, level: string, l: Langs): Content<GrammarLesson> {
  // The rule of a topic is written once and kept: from then on only the exercises are new.
  const noteKey = `theory|${l.targetLang}|${l.nativeLang}|${topicName}`;
  const key = `grammar|${l.targetLang}|${level}|${topicName}`;
  const bkey = bankKey(key, l);
  return {
    key,
    load: async (update) => {
      await warm(bkey);
      const known = notes.get(noteKey);
      const size = bank.size(bkey);
      const full = size >= BANK_FULL;
      const saved = bank.pick<Exercise>(bkey, full ? SESSION : FROM_BANK).map((it) => it.data);
      // Enough saved exercises and the rule already written: nothing to generate, nothing to wait for.
      if (known && full && saved.length >= 8) return { theory: known, exercises: saved, fallback: false };

      let noted = false;
      const build = (lesson: GrammarLesson): GrammarLesson => {
        if (lesson.theory && !known && !noted && !lesson.fallback) {
          noted = true;
          notes.set(noteKey, lesson.theory);
        }
        // Each new exercise goes into the bank the moment it is complete; generic stand-ins never do.
        const fresh = !lesson.fallback
          ? bank.add(bkey, lesson.exercises, exercisePrint, 80).map((it) => it.data)
          : saved.length >= 4
          ? []
          : lesson.exercises.map((ex, i) => ({ ...ex, id: `standin_${i}_${ex.id}` }));
        const ids = new Set(saved.map((ex) => ex.id));
        return { theory: lesson.theory || known, exercises: [...saved, ...fresh.filter((ex) => !ids.has(ex.id))], fallback: lesson.fallback && saved.length < 4 };
      };
      // What is already here goes on screen before the first byte comes back.
      if (known || saved.length) update({ theory: known, exercises: saved, fallback: false });
      const wanted = Math.max(4, SESSION - saved.length);
      const lesson = await generateGrammarLesson(
        topicName,
        level,
        l.targetLang,
        l.nativeLang,
        l.targetName,
        l.nativeName,
        (partial) => update(build(partial)),
        Boolean(known),
        wanted,
        bank.known(bkey, (ex) => ex?.domanda || '', 15)
      ).catch((err) => {
        // The AI is unreachable but the bank is not empty: the session goes on with what is saved.
        if (saved.length >= 4) return { theory: known, exercises: [], fallback: false } as GrammarLesson;
        throw err;
      });
      return build(lesson);
    },
    good: (lesson) => !lesson.fallback && lesson.exercises.length >= 4,
  };
}

export function scenarioContent(id: string, name: string, level: string, l: Langs): Content<ScenarioContent> {
  const seed = SEED_SCENARIOS[id];
  const key = `scenario|${l.targetLang}|${level}|${id.startsWith('custom_') ? name.trim().toLowerCase() : id}`;
  const bkey = bankKey(key, l);
  const print = (c: ScenarioContent) => fingerprint(c.scenarioTitle, c.vocabulary.slice(0, 4).map((v) => v.termine).join(' '));
  const good = (c: ScenarioContent) => c.vocabulary.length >= 4 && !(seed && c.vocabulary[0]?.termine === seed.vocabulary[0]?.termine);
  const write = (update?: (c: ScenarioContent) => void) => generateScenarioContent(name, id, level, l.nativeLang, l.targetLang, l.nativeName, l.targetName, update);
  return {
    key,
    load: async (update) => {
      await warm(bkey);
      const [saved] = bank.pick<ScenarioContent>(bkey, 1, 7);
      if (saved) {
        bank.seen(saved.id);
        if (bank.size(bkey) < 3) write().then((c) => good(c) && bank.add(bkey, [c], print, 6)).catch(() => {});
        return { ...saved.data, scenarioId: id };
      }
      const full = await write(update);
      if (!good(full)) return full;
      const [item] = bank.add(bkey, [full], print, 6);
      if (item) bank.seen(item.id);
      return item ? item.data : full;
    },
    good,
  };
}

export function wordsContent(level: string, topic: string, count: number, existing: string[], l: Langs): Content<SuggestedWord[]> {
  return {
    key: `words|${l.targetLang}|${level}|${topic}`,
    load: (update) => generateSuggestedVocab(count, level, l.targetLang, l.nativeLang, l.targetName, l.nativeName, existing, topic, update),
    good: (words) => words.length >= 3,
  };
}

/** A test taken from the bank keeps the mix a freshly written one has. */
function savedQuiz(bkey: string, mix: Array<[string, number]> | null): any[] | null {
  if (bank.size(bkey) < 20) return null;
  const pool = bank.pick<any>(bkey, 40, 3).map((it) => it.data);
  if (!mix) return pool.length >= 10 ? pool.slice(0, 10) : null;
  const out: any[] = [];
  for (const [kind, n] of mix) {
    const part = pool.filter((q) => (q.lezioneTipo || 'vocabolario') === kind).slice(0, n);
    if (part.length < n) return null;
    out.push(...part);
  }
  return out;
}

function quizContent(key: string, l: Langs, mix: Array<[string, number]> | null, write: (update: (q: any[]) => void) => Promise<any[]>): Content<any[]> {
  const bkey = bankKey(key, l);
  return {
    key,
    load: async (update) => {
      await warm(bkey);
      const saved = savedQuiz(bkey, mix);
      if (saved) return saved;
      const keep = (questions: any[]) => bank.add(bkey, questions, exercisePrint, 80).map((it) => it.data);
      const fresh = await write((partial) => update(keep(partial)));
      return keep(fresh);
    },
    good: (q) => q.length >= 6,
  };
}

export function checkpointContent(level: string, topics: string[], l: Langs): Content<any[]> {
  return quizContent(
    `checkpoint|${l.targetLang}|${level}|${topics.join(',').slice(0, 120)}`,
    l,
    [
      ['vocabolario', 4],
      ['grammatica', 4],
      ['lettura', 2],
    ],
    (update) => generateCheckpointQuestions(level, topics, l.targetLang, l.nativeLang, l.targetName, l.nativeName, update)
  );
}

export function miniTestContent(currentLevel: string, nextLevel: string, l: Langs): Content<any[]> {
  return quizContent(`minitest|${l.targetLang}|${currentLevel}|${nextLevel}`, l, null, (update) =>
    generateMiniTestQuestions(currentLevel, nextLevel, l.targetLang, l.nativeLang, l.targetName, l.nativeName, update)
  );
}
