import { CEFRLevel, GrammarTopic, LessonItem, LessonPath, UserProfile, VocabItem } from '../types';
import { GRAMMAR_SYLLABUS } from '../data/grammarSyllabus';
import { NATIVE_LANGUAGES, TARGET_LANGUAGES } from '../data/languages';
import { viewOf } from '../engine/distractors';
import { checkpointContent, Content, grammarContent, Langs, prepareContent, readingContent, wordsContent } from './content';
import { fetchLessonPath } from './firebase';

/**
 * Knowing what the learner will do next, and having it written before they ask.
 * The path always knows its next stop, so its content is prepared as soon as the app opens
 * and again every time a lesson is completed.
 */

export const LESSON_WORDS = 7;

export function langsOf(user: UserProfile): Langs {
  const targetLang = user.activeProfileId || 'en';
  const nativeLang = user.nativeLanguage || 'it';
  return {
    targetLang,
    nativeLang,
    targetName: TARGET_LANGUAGES.find((l) => l.code === targetLang)?.name || targetLang.toUpperCase(),
    nativeName: NATIVE_LANGUAGES.find((l) => l.code === nativeLang)?.name || nativeLang.toUpperCase(),
  };
}

export const levelOf = (user: UserProfile): CEFRLevel => (user.livelloStudioAttivo || user.currentLevel || 'A1') as CEFRLevel;

/** The words of the tana a vocabulary lesson brings back: the weakest three. */
export const weakestWords = (tana: VocabItem[]): VocabItem[] => [...tana].sort((a, b) => a.box - b.box || b.wrongCount - a.wrongCount).slice(0, 3);

export const lessonTopic = (lesson: LessonItem, level: string, topics: GrammarTopic[] = GRAMMAR_SYLLABUS): GrammarTopic =>
  topics.find((tp) => tp.id === lesson.argomentoRiferimento) || topics.find((tp) => tp.level === level) || topics[0];

/** What a lesson of the path is made of. The lesson screen and the preparation ask for exactly the same thing. */
export function lessonContent(lesson: LessonItem, user: UserProfile, tana: VocabItem[], topics: GrammarTopic[] = GRAMMAR_SYLLABUS): Content<any> {
  const langs = langsOf(user);
  const level = levelOf(user);
  if (lesson.tipo === 'vocabolario') {
    const wanted = LESSON_WORDS - weakestWords(tana).length;
    return wordsContent(level, lesson.title || lesson.argomentoRiferimento, wanted + 2, tana.map((v) => viewOf(v, langs.nativeLang).foreign), langs);
  }
  if (lesson.tipo === 'grammatica') {
    const topic = lessonTopic(lesson, level, topics);
    return grammarContent(topic.name, topic.level || level, langs);
  }
  return readingContent(level, lesson.argomentoRiferimento || 'Sorprendimi', langs);
}

export const pathTopics = (path: LessonPath): string[] => (path.lezioni || []).map((l) => `${l.tipo}: ${l.title || l.argomentoRiferimento}`);

/** The next stop of the path: the first lesson still to do, or the checkpoint when all are done. */
export function prepareOnPath(path: LessonPath | null, user: UserProfile, tana: VocabItem[]): void {
  if (!path?.lezioni?.length) return;
  const next = path.lezioni.find((l) => l.stato !== 'completata');
  if (next) prepareContent(lessonContent(next, user, tana));
  else if (path.checkpointSuperato !== true) prepareContent(checkpointContent(levelOf(user), pathTopics(path), langsOf(user)));
}

/** When the app opens: look at where the learner is on the path and get that lesson ready. */
export async function prepareAtStart(user: UserProfile, tana: VocabItem[]): Promise<void> {
  try {
    const path = await fetchLessonPath(user.userId, user.activeProfileId || 'en');
    if (path && path.livelloTarget === levelOf(user)) prepareOnPath(path, user, tana);
  } catch {
    /* nothing prepared: the lesson is simply written when it is opened */
  }
}
