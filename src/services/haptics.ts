/** Short vibrations that make answers feel physical (Android; silently ignored elsewhere). */
function buzz(pattern: number | number[]): void {
  try {
    if (localStorage.getItem('raccoonary_sound_enabled') === 'false') return;
    navigator.vibrate?.(pattern);
  } catch {
    /* not supported */
  }
}

export const haptic = {
  tap: () => buzz(8),
  right: () => buzz(18),
  wrong: () => buzz([30, 50, 30]),
  win: () => buzz([20, 40, 20, 40, 60]),
};
