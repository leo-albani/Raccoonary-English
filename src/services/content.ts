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

export function readingContent(level: string, genre: string, l: Langs): Content<ReadingText> {
  return {
    key: `reading|${l.targetLang}|${level}|${genre}`,
    load: (update) => generateReadingText(level, genre, l.targetLang, l.nativeLang, l.targetName, l.nativeName, update),
    good: (t) => (t.paragraphs || []).filter(Boolean).length >= 2 && (t.domande || []).length >= 1,
  };
}

export function grammarContent(topicName: string, level: string, l: Langs): Content<GrammarLesson> {
  // The rule of a topic is written once and kept: from then on only the exercises are new.
  const noteKey = `theory|${l.targetLang}|${l.nativeLang}|${topicName}`;
  return {
    key: `grammar|${l.targetLang}|${level}|${topicName}`,
    load: async (update) => {
      const known = notes.get(noteKey);
      let noted = false;
      const withRule = (lesson: GrammarLesson): GrammarLesson => {
        if (lesson.theory && !known && !noted && !lesson.fallback) {
          noted = true;
          notes.set(noteKey, lesson.theory);
        }
        return lesson.theory ? lesson : { ...lesson, theory: known };
      };
      // With the rule already known, show it before the first byte comes back.
      if (known) update({ theory: known, exercises: [], fallback: false });
      const full = await generateGrammarLesson(
        topicName,
        level,
        l.targetLang,
        l.nativeLang,
        l.targetName,
        l.nativeName,
        (partial) => update(withRule(partial)),
        Boolean(known)
      );
      return withRule(full);
    },
    good: (lesson) => !lesson.fallback && lesson.exercises.length >= 4,
  };
}

export function scenarioContent(id: string, name: string, level: string, l: Langs): Content<ScenarioContent> {
  const seed = SEED_SCENARIOS[id];
  return {
    key: `scenario|${l.targetLang}|${level}|${id.startsWith('custom_') ? name.trim().toLowerCase() : id}`,
    load: (update) => generateScenarioContent(name, id, level, l.nativeLang, l.targetLang, l.nativeName, l.targetName, update),
    good: (c) => c.vocabulary.length >= 4 && !(seed && c.vocabulary[0]?.termine === seed.vocabulary[0]?.termine),
  };
}

export function wordsContent(level: string, topic: string, count: number, existing: string[], l: Langs): Content<SuggestedWord[]> {
  return {
    key: `words|${l.targetLang}|${level}|${topic}`,
    load: (update) => generateSuggestedVocab(count, level, l.targetLang, l.nativeLang, l.targetName, l.nativeName, existing, topic, update),
    good: (words) => words.length >= 3,
  };
}

export function checkpointContent(level: string, topics: string[], l: Langs): Content<any[]> {
  return {
    key: `checkpoint|${l.targetLang}|${level}|${topics.join(',').slice(0, 120)}`,
    load: (update) => generateCheckpointQuestions(level, topics, l.targetLang, l.nativeLang, l.targetName, l.nativeName, update),
    good: (q) => q.length >= 6,
  };
}

export function miniTestContent(currentLevel: string, nextLevel: string, l: Langs): Content<any[]> {
  return {
    key: `minitest|${l.targetLang}|${currentLevel}|${nextLevel}`,
    load: (update) => generateMiniTestQuestions(currentLevel, nextLevel, l.targetLang, l.nativeLang, l.targetName, l.nativeName, update),
    good: (q) => q.length >= 6,
  };
}
