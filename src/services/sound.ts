/**
 * Web Audio API synthesized sound engine for Raccoonary.
 * Generates audio tones dynamically with smooth gain ramps to avoid clicks.
 * Does not require external audio files.
 */

let audioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (!audioCtx) {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (AudioContextClass) {
      audioCtx = new AudioContextClass();
    }
  }
  if (audioCtx && audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

const KEY_SOUND = 'raccoonary_sound_enabled';
const KEY_HAPTICS = 'raccoonary_haptics';
const KEY_LISTENING = 'raccoonary_listening';
const KEY_LISTENING_PAUSE = 'raccoonary_listening_paused_until';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}
function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode */
  }
}

function isAppleMobile(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * iPhone and iPad: play the effects as "ambient" sound, which the silent switch mutes and which does not stop the
 * music already playing. (Recording needs the default session back: see `setAudioSession('auto')`.)
 */
export function setAudioSession(type: 'ambient' | 'auto'): void {
  try {
    const session = (navigator as unknown as { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== type) session.type = type;
  } catch {
    /* not supported */
  }
}

/**
 * Sound effects. A web app cannot see whether an Android phone is on silent (silent mode mutes the ringer, not the
 * media volume the effects use), so there the effects stay off until the learner turns them on. On iPhone the silent
 * switch does mute them, so they start on.
 */
export function isSoundEnabled(): boolean {
  const saved = read(KEY_SOUND);
  if (saved === 'true') return true;
  if (saved === 'false') return false;
  return isAppleMobile();
}

export function setSoundEnabled(enabled: boolean): void {
  write(KEY_SOUND, enabled ? 'true' : 'false');
}

export function isHapticsEnabled(): boolean {
  return read(KEY_HAPTICS) !== 'false';
}

export function setHapticsEnabled(enabled: boolean): void {
  write(KEY_HAPTICS, enabled ? 'true' : 'false');
}

/** Exercises that can only be done by listening (dictation). */
export function isListeningEnabled(): boolean {
  return read(KEY_LISTENING) !== 'false';
}

export function setListeningEnabled(enabled: boolean): void {
  write(KEY_LISTENING, enabled ? 'true' : 'false');
  if (enabled) write(KEY_LISTENING_PAUSE, '0');
}

/** "I can't listen right now": no listening exercises for a while. */
export function pauseListening(minutes = 15): void {
  write(KEY_LISTENING_PAUSE, String(Date.now() + minutes * 60000));
}

export function canListenNow(): boolean {
  return isListeningEnabled() && Date.now() > Number(read(KEY_LISTENING_PAUSE) || 0);
}

export type SoundEffect = 'correct' | 'review' | 'sessionComplete' | 'acorn' | 'levelAchieved';

export function playSound(effect: SoundEffect): void {
  if (!isSoundEnabled()) return;
  setAudioSession('ambient');
  const ctx = getAudioContext();
  if (!ctx) return;

  const now = ctx.currentTime;

  try {
    if (effect === 'correct') {
      // 2 short ascending bright notes (e.g. C5 -> E5)
      const notes = [523.25, 659.25];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.09);
        osc.connect(gain);
        gain.connect(ctx.destination);

        const start = now + idx * 0.09;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.18, start + 0.01);
        gain.gain.linearRampToValueAtTime(0, start + 0.1);

        osc.start(start);
        osc.stop(start + 0.1);
      });
    } else if (effect === 'review') {
      // 1 short soft warm note (330Hz), never a harsh alarm/buzzer
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(330, now);
      osc.connect(gain);
      gain.connect(ctx.destination);

      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.12, now + 0.015);
      gain.gain.linearRampToValueAtTime(0, now + 0.18);

      osc.start(now);
      osc.stop(now + 0.18);
    } else if (effect === 'sessionComplete') {
      // 4 ascending arpeggio notes
      const notes = [440, 554.37, 659.25, 880];
      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.08);
        osc.connect(gain);
        gain.connect(ctx.destination);

        const start = now + idx * 0.08;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.18, start + 0.01);
        gain.gain.linearRampToValueAtTime(0, start + 0.15);

        osc.start(start);
        osc.stop(start + 0.15);
      });
    } else if (effect === 'acorn') {
      // Quick high "pop" pitch sweep
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1320, now + 0.08);
      osc.connect(gain);
      gain.connect(ctx.destination);

      gain.gain.setValueAtTime(0, now);
      gain.gain.linearRampToValueAtTime(0.2, now + 0.008);
      gain.gain.linearRampToValueAtTime(0, now + 0.09);

      osc.start(now);
      osc.stop(now + 0.09);
    } else if (effect === 'levelAchieved') {
      // Full rich chord (C5, E5, G5, C6) with lingering decay
      const chord = [523.25, 659.25, 783.99, 1046.50];
      chord.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.03);
        osc.connect(gain);
        gain.connect(ctx.destination);

        const start = now + idx * 0.03;
        gain.gain.setValueAtTime(0, start);
        gain.gain.linearRampToValueAtTime(0.12, start + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.6);

        osc.start(start);
        osc.stop(start + 0.6);
      });
    }
  } catch (e) {
    console.error('Audio playback error:', e);
  }
}
