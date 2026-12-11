import type { Lang } from './types';

export interface Settings {
  explainLang: Lang;
  mcFeedback: 'instant' | 'end';
  sourceFilter: 'original' | 'generated' | 'both';
  distribution: 'sample' | 'syllabus';
  timerMinutes: { biology: number | null; chemistry: number | null };
  /** Hinweis „So funktioniert’s“ auf der Startseite ausgeblendet */
  hideIntro: boolean;
}

const KEY = 'helixa:v1:settings';

export const DEFAULT_SETTINGS: Settings = {
  explainLang: 'de',
  mcFeedback: 'instant',
  sourceFilter: 'both',
  distribution: 'sample',
  timerMinutes: { biology: null, chemistry: null },
  hideIntro: false,
};

let current: Settings | null = null;

export function getSettings(): Settings {
  if (!current) {
    try {
      const raw = localStorage.getItem(KEY);
      current = { ...DEFAULT_SETTINGS, ...(raw ? (JSON.parse(raw) as Partial<Settings>) : {}) };
    } catch {
      current = { ...DEFAULT_SETTINGS };
    }
  }
  return current;
}

export function updateSettings(patch: Partial<Settings>): Settings {
  current = { ...getSettings(), ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
  return current;
}

/** Ersetzt alle Einstellungen (Import). */
export function replaceSettings(next: Settings): Settings {
  current = { ...DEFAULT_SETTINGS, ...next };
  try {
    localStorage.setItem(KEY, JSON.stringify(current));
  } catch {
    /* ignore */
  }
  return current;
}
