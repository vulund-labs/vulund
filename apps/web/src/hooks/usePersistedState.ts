import {useEffect, useState} from 'react';

/**
 * Versioned localStorage-backed state for demo UI preferences. Reads once on
 * mount, writes on change, and falls back silently when storage is unavailable.
 */
export function usePersistedState<T>(
  key: string,
  defaultValue: T,
  validate: (value: unknown) => value is T,
): [T, (value: T | ((previous: T) => T)) => void] {
  const [value, setValue] = useState<T>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      if (!raw) return defaultValue;
      const parsed: unknown = JSON.parse(raw);
      return validate(parsed) ? parsed : defaultValue;
    } catch {
      return defaultValue;
    }
  });

  useEffect(() => {
    try {
      window.localStorage.setItem(key, JSON.stringify(value));
    } catch {
      /* private mode: keep the in-memory value */
    }
  }, [key, value]);

  return [value, setValue];
}

/** Returns true when the raw value is a finite number in range. */
export function isNumberInRange(min: number, max: number) {
  return (value: unknown): value is number =>
    typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}
