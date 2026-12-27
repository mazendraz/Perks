import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

const PREFIX = 'perks-setup:';
/** What is kept: the typed value, and the saved one it was typed over. */
type Kept<T> = { from: string; value: T };

/**
 * The value a step opens with. Typing continues from where it stopped, unless the step was saved
 * since from another device: then what was saved wins, and the older copy here is left behind.
 */
export function openingValue<T>(kept: string | null, saved: T): T {
  if (!kept) return saved;
  try {
    const copy = JSON.parse(kept) as Partial<Kept<T>> | T;
    // Copies from before the saved value was kept beside them hold the value alone.
    if (!copy || typeof copy !== 'object' || !('from' in copy && 'value' in copy)) return copy as T;
    return copy.from === JSON.stringify(saved) ? (copy.value as T) : saved;
  } catch {
    return saved;
  }
}

/**
 * What the owner typed in a setup step, kept on this phone until the step is saved: a refresh or
 * a call in the middle never loses it.
 */
export function useStepDraft<T>(
  key: string,
  initial: () => T,
): [T, Dispatch<SetStateAction<T>>, () => void] {
  const [from] = useState(() => initial());
  const [value, setValue] = useState<T>(() => {
    try {
      return openingValue(localStorage.getItem(PREFIX + key), from);
    } catch {
      /* Storage blocked: the step starts from what was saved on the server. */
      return from;
    }
  });
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) return;
    try {
      const kept: Kept<T> = { from: JSON.stringify(from), value };
      localStorage.setItem(PREFIX + key, JSON.stringify(kept));
    } catch {
      /* Nothing kept: saving the step still works. */
    }
  }, [key, touched, value, from]);
  return [
    value,
    (next) => {
      setTouched(true);
      setValue(next);
    },
    () => {
      setTouched(false);
      try {
        localStorage.removeItem(PREFIX + key);
      } catch {
        /* Nothing was kept. */
      }
    },
  ];
}
