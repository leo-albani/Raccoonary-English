import { useRef } from 'react';
import { PlayExercise } from './ExercisePlayer';

/**
 * Exercises that arrive a few at a time. Each one is prepared once and keeps its place in the queue for good:
 * later, fuller versions of the same list can add to the end but never move or reshuffle what is already there.
 */
export function useGrowing<Raw>(
  items: Raw[],
  idOf: (item: Raw, index: number) => string,
  make: (item: Raw, index: number) => PlayExercise | null,
  session: unknown
): { plays: PlayExercise[]; raws: Raw[] } {
  const ref = useRef<{ session: unknown; order: string[]; seen: Map<string, { play: PlayExercise; raw: Raw } | null> }>({
    session,
    order: [],
    seen: new Map(),
  });
  if (ref.current.session !== session) ref.current = { session, order: [], seen: new Map() };
  const { order, seen } = ref.current;
  items.forEach((item, i) => {
    const id = idOf(item, i);
    if (seen.has(id)) return;
    const play = make(item, i);
    seen.set(id, play ? { play, raw: item } : null);
    if (play) order.push(id);
  });
  const entries = order.map((id) => seen.get(id)!);
  return { plays: entries.map((e) => e.play), raws: entries.map((e) => e.raw) };
}
