/**
 * One place for everything spoken: reading text aloud with the best voice the device has,
 * and turning a microphone recording into a small WAV the server can listen to.
 */

const LOCALES: Record<string, string[]> = {
  en: ['en-US', 'en-GB'],
  es: ['es-ES', 'es-MX'],
  fr: ['fr-FR'],
  de: ['de-DE'],
  it: ['it-IT'],
  pt: ['pt-PT', 'pt-BR'],
  ja: ['ja-JP'],
  zh: ['zh-CN'],
  ru: ['ru-RU'],
};

export function localeFor(lang: string): string {
  return (LOCALES[lang] || [`${lang}-${lang.toUpperCase()}`])[0];
}

function synth(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : null;
}

let cachedVoices: SpeechSynthesisVoice[] = [];

function loadVoices(): SpeechSynthesisVoice[] {
  const s = synth();
  if (!s) return [];
  const voices = s.getVoices();
  if (voices.length) cachedVoices = voices;
  return cachedVoices;
}

if (synth()) {
  loadVoices();
  // Chrome fills the voice list asynchronously.
  synth()!.addEventListener?.('voiceschanged', loadVoices);
}

/** Higher is better. Device voices marked natural/enhanced sound far less robotic than the default. */
function voiceRank(voice: SpeechSynthesisVoice, lang: string): number {
  const name = voice.name.toLowerCase();
  const vlang = voice.lang.replace('_', '-').toLowerCase();
  const wanted = (LOCALES[lang] || []).map((l) => l.toLowerCase());
  let score = 0;
  if (!vlang.startsWith(lang.toLowerCase())) return -1;
  const idx = wanted.indexOf(vlang);
  score += idx === 0 ? 30 : idx > 0 ? 20 : 10;
  if (/natural|neural|enhanced|premium|siri/.test(name)) score += 25;
  if (/google/.test(name)) score += 15;
  if (/samantha|daniel|karen|moira|serena|ava|allison|zoe/.test(name)) score += 10;
  if (/compact|eloquence|novelty|whisper|bad news|bells|boing|bubbles|cellos|jester|organ|trinoids|zarvox|albert|fred|junior|ralph|kathy/.test(name)) score -= 40;
  if (voice.localService) score += 3;
  return score;
}

export function bestVoice(lang: string): SpeechSynthesisVoice | null {
  const voices = loadVoices();
  let best: SpeechSynthesisVoice | null = null;
  let bestScore = 0;
  voices.forEach((v) => {
    const r = voiceRank(v, lang);
    if (r > bestScore) {
      best = v;
      bestScore = r;
    }
  });
  return best;
}

/**
 * A voice for each character of a dialogue: different device voices when there are several good ones,
 * otherwise the same voice at a different pitch.
 */
function voiceForPart(lang: string, part: number): { voice: SpeechSynthesisVoice | null; pitch: number } {
  const ranked = loadVoices()
    .map((voice) => ({ voice, rank: voiceRank(voice, lang) }))
    .filter((v) => v.rank > 0)
    .sort((a, b) => b.rank - a.rank);
  if (!ranked.length) return { voice: null, pitch: [1, 0.8, 1.25][part % 3] };
  const good = ranked.filter((v) => v.rank >= ranked[0].rank - 20);
  if (good.length > 1) return { voice: good[part % good.length].voice, pitch: part < good.length ? 1 : 0.85 };
  return { voice: ranked[0].voice, pitch: [1, 0.8, 1.25][part % 3] };
}

export function canSpeak(): boolean {
  return Boolean(synth());
}

export interface SpeakOptions {
  /** 1 is natural speed; 0.6 is the slow speed used to hear each sound. */
  rate?: number;
  onEnd?: () => void;
  /** Which character is speaking (0 for the first), so that each one sounds different. */
  part?: number;
}

export function speak(text: string, lang: string, options: SpeakOptions = {}): void {
  const s = synth();
  if (!s || !text) {
    options.onEnd?.();
    return;
  }
  try {
    s.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    const cast = options.part === undefined ? null : voiceForPart(lang, options.part);
    const voice = cast ? cast.voice : bestVoice(lang);
    if (voice) utterance.voice = voice;
    if (cast) utterance.pitch = cast.pitch;
    utterance.lang = voice?.lang || localeFor(lang);
    utterance.rate = options.rate ?? 0.95;
    utterance.onend = () => options.onEnd?.();
    utterance.onerror = () => options.onEnd?.();
    s.speak(utterance);
  } catch {
    options.onEnd?.();
  }
}

export function stopSpeaking(): void {
  try {
    synth()?.cancel();
  } catch {
    /* nothing to stop */
  }
}

/* ---------- Recording ---------- */

export function canRecord(): boolean {
  return (
    typeof navigator !== 'undefined' &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== 'undefined'
  );
}

function writeString(view: DataView, offset: number, text: string) {
  for (let i = 0; i < text.length; i++) view.setUint8(offset + i, text.charCodeAt(i));
}

/** Encode mono float samples as 16-bit PCM WAV. */
export function encodeWav(samples: Float32Array, sampleRate: number): ArrayBuffer {
  const buffer = new ArrayBuffer(44 + samples.length * 2);
  const view = new DataView(buffer);
  writeString(view, 0, 'RIFF');
  view.setUint32(4, 36 + samples.length * 2, true);
  writeString(view, 8, 'WAVE');
  writeString(view, 12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeString(view, 36, 'data');
  view.setUint32(40, samples.length * 2, true);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(44 + i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  return buffer;
}

function toBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

export interface PreparedRecording {
  wavBase64: string;
  seconds: number;
  /** Loudest sample, 0..1. Near zero means the microphone picked up nothing. */
  peak: number;
}

/**
 * Convert whatever the browser recorded (webm on Chrome, mp4 on Safari) into 16 kHz mono WAV.
 * WAV is accepted everywhere, and at 16 kHz ten seconds are about 320 KB.
 */
export async function prepareRecording(blob: Blob): Promise<PreparedRecording | null> {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx();
    const decoded = await ctx.decodeAudioData(await blob.arrayBuffer());
    ctx.close().catch(() => {});

    const targetRate = 16000;
    const length = Math.max(1, Math.ceil(decoded.duration * targetRate));
    const offline = new OfflineAudioContext(1, length, targetRate);
    const source = offline.createBufferSource();
    source.buffer = decoded;
    source.connect(offline.destination);
    source.start();
    const rendered = await offline.startRendering();
    const samples = rendered.getChannelData(0);

    let peak = 0;
    for (let i = 0; i < samples.length; i++) {
      const a = Math.abs(samples[i]);
      if (a > peak) peak = a;
    }
    return { wavBase64: toBase64(encodeWav(samples, targetRate)), seconds: decoded.duration, peak };
  } catch {
    return null;
  }
}
