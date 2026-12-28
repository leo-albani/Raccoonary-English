/**
 * Client for the review and pronunciation endpoints added with the redesign.
 * Every call has a timeout and fails soft: the app keeps working offline with the built-in engine.
 */

async function postJson<T>(path: string, body: unknown, timeoutMs: number): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export interface Confusable {
  term: string;
  translation: string;
}

/** One call for the whole session: wrong answers written for each word. */
export async function fetchConfusables(
  items: Array<{ id: string; term: string; translation: string }>,
  targetName: string,
  nativeName: string
): Promise<Record<string, Confusable[]>> {
  if (!items.length) return {};
  const data = await postJson<{ voci?: Array<{ id: string; trabocchetti: Confusable[] }> }>(
    '/api/generate-confusables',
    { items, targetName, nativeName },
    12000
  );
  const out: Record<string, Confusable[]> = {};
  (data?.voci || []).forEach((v) => {
    if (v?.id && Array.isArray(v.trabocchetti) && v.trabocchetti.length) out[v.id] = v.trabocchetti;
  });
  return out;
}

export interface PronunciationInfo {
  ipa: string;
  tip: string;
}

export async function fetchPronunciationPack(
  items: Array<{ id: string; term: string }>,
  targetName: string,
  nativeName: string
): Promise<Record<string, PronunciationInfo>> {
  if (!items.length) return {};
  const data = await postJson<{ voci?: Array<{ id: string; ipa: string; tip: string }> }>(
    '/api/pronunciation-pack',
    { items, targetName, nativeName },
    12000
  );
  const out: Record<string, PronunciationInfo> = {};
  (data?.voci || []).forEach((v) => {
    if (v?.id && (v.ipa || v.tip)) out[v.id] = { ipa: v.ipa || '', tip: v.tip || '' };
  });
  return out;
}

export interface PronunciationAssessment {
  audible: boolean;
  heard: string;
  score: number;
  words: Array<{ word: string; ok: boolean; note: string }>;
  tip: string;
}

/** Send the recording (16 kHz mono WAV, base64) to be listened to. Null when the service is unreachable. */
export async function assessPronunciation(
  audioBase64: string,
  text: string,
  targetName: string,
  nativeName: string
): Promise<PronunciationAssessment | null> {
  const data = await postJson<PronunciationAssessment & { error?: string }>(
    '/api/assess-pronunciation',
    { audioBase64, mimeType: 'audio/wav', text, targetName, nativeName },
    20000
  );
  if (!data || data.error || typeof data.score !== 'number') return null;
  return data;
}
