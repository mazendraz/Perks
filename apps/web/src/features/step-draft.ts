import { useEffect, useState, type Dispatch, type SetStateAction } from 'react';

const PREFIX = 'perks-setup:';
/**
 * What the owner typed in a setup step, kept on this phone until the step is saved: a refresh or
 * a call in the middle never loses it.
 */
export function useStepDraft<T>(
  key: string,
  initial: () => T,
): [T, Dispatch<SetStateAction<T>>, () => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const saved = localStorage.getItem(PREFIX + key);
      if (saved) return JSON.parse(saved) as T;
    } catch {
      /* Storage blocked: the step starts from what was saved on the server. */
    }
    return initial();
  });
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (!touched) return;
    try {
      localStorage.setItem(PREFIX + key, JSON.stringify(value));
    } catch {
      /* Nothing kept: saving the step still works. */
    }
  }, [key, touched, value]);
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
