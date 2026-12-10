import type { Question, Score, Subject } from './types';

/**
 * Dauerhafter Lernfortschritt (localStorage `helixa:v1:progress`):
 *  - stats:    pro Frage gesehen / Summe der Punkte / letztes Ergebnis
 *  - errorBox: Fehlerkiste pro Fach; eine Frage verlässt sie erst nach 2× richtig in Folge
 *  - runs:     die letzten 50 abgeschlossenen Durchgänge
 */
export interface QuestionStat {
  seen: number;
  points: number;
  last: Score;
  lastAt: number;
}

export interface ErrorEntry {
  /** richtige Antworten in Folge, seit die Frage (zuletzt) falsch war */
  streak: number;
  addedAt: number;
  wrong: number;
}

export interface RunSummary {
  subject: Subject;
  mode: string;
  title: string;
  points: number;
  max: number;
  at: number;
}

export interface Progress {
  version: 1;
  stats: Record<string, QuestionStat>;
  errorBox: Record<Subject, Record<string, ErrorEntry>>;
  runs: RunSummary[];
}

/** So oft muss eine Frage in Folge richtig beantwortet werden, um die Fehlerkiste zu verlassen. */
export const STREAK_TO_LEAVE = 2;

const KEY = 'helixa:v1:progress';

export function emptyProgress(): Progress {
  return { version: 1, stats: {}, errorBox: { biology: {}, chemistry: {} }, runs: [] };
}

let cache: Progress | null = null;

export function getProgress(): Progress {
  if (!cache) {
    try {
      const raw = localStorage.getItem(KEY);
      cache = raw ? normalizeProgress(JSON.parse(raw)) : emptyProgress();
    } catch {
      cache = emptyProgress();
    }
  }
  return cache;
}

function save(p: Progress): void {
  cache = p;
  try {
    localStorage.setItem(KEY, JSON.stringify(p));
  } catch {
    /* Speicher voll/privat – Fortschritt bleibt für diese Sitzung im Speicher */
  }
}

/** Prüft und vervollständigt einen gelesenen/importierten Fortschritt; wirft bei ungültigem Format. */
export function normalizeProgress(raw: unknown): Progress {
  if (!raw || typeof raw !== 'object') throw new Error('Kein gültiger Fortschritt');
  const r = raw as Partial<Progress>;
  if (r.version !== 1) throw new Error('Unbekannte Version des Fortschritts');
  const p = emptyProgress();
  for (const [qid, s] of Object.entries(r.stats ?? {})) {
    if (s && typeof s.seen === 'number' && typeof s.points === 'number') p.stats[qid] = s;
  }
  for (const subj of ['biology', 'chemistry'] as Subject[]) {
    for (const [qid, e] of Object.entries(r.errorBox?.[subj] ?? {})) {
      if (e && typeof e.streak === 'number') p.errorBox[subj][qid] = e;
    }
  }
  p.runs = Array.isArray(r.runs) ? r.runs.slice(-50) : [];
  return p;
}

/** Reine Funktion: wendet ein Ergebnis auf den Fortschritt an (für Tests ohne localStorage). */
export function applyAnswer(p: Progress, subject: Subject, qid: string, score: Score, now = Date.now()): Progress {
  const st = p.stats[qid] ?? { seen: 0, points: 0, last: 0, lastAt: 0 };
  p.stats[qid] = { seen: st.seen + 1, points: st.points + score, last: score, lastAt: now };

  const box = p.errorBox[subject];
  const entry = box[qid];
  if (score < 1) {
    // falsch oder nur teilweise richtig → in die Kiste bzw. Serie zurücksetzen
    box[qid] = { streak: 0, addedAt: entry?.addedAt ?? now, wrong: (entry?.wrong ?? 0) + 1 };
  } else if (entry) {
    const streak = entry.streak + 1;
    if (streak >= STREAK_TO_LEAVE) delete box[qid];
    else box[qid] = { ...entry, streak };
  }
  return p;
}

/** Speichert Ergebnisse; mit run zusätzlich die Zusammenfassung des Durchgangs. */
export function recordResults(
  subject: Subject,
  results: { qid: string; score: Score }[],
  run?: Omit<RunSummary, 'subject' | 'at'>,
): void {
  const p = getProgress();
  const now = Date.now();
  for (const r of results) applyAnswer(p, subject, r.qid, r.score, now);
  if (run) {
    p.runs.push({ ...run, subject, at: now });
    p.runs = p.runs.slice(-50);
  }
  save(p);
}

export function errorBoxIds(subject: Subject): string[] {
  const box = getProgress().errorBox[subject];
  return Object.keys(box).sort((a, b) => box[a].addedAt - box[b].addedAt);
}

export interface ChapterProgress {
  chapter: string;
  total: number;
  answered: number;
  /** Anteil richtig (letztes Ergebnis je beantworteter Frage), 0…1 */
  correct: number;
}

export function chapterProgress(questions: Iterable<Question>, p: Progress = getProgress()): Map<string, ChapterProgress> {
  const out = new Map<string, ChapterProgress>();
  const pointsByChapter = new Map<string, number>();
  for (const q of questions) {
    const c = out.get(q.chapter) ?? { chapter: q.chapter, total: 0, answered: 0, correct: 0 };
    c.total++;
    const st = p.stats[q.id];
    if (st) {
      c.answered++;
      pointsByChapter.set(q.chapter, (pointsByChapter.get(q.chapter) ?? 0) + st.last);
    }
    out.set(q.chapter, c);
  }
  for (const c of out.values()) c.correct = c.answered ? (pointsByChapter.get(c.chapter) ?? 0) / c.answered : 0;
  return out;
}

export function subjectProgress(questions: Iterable<Question>, p: Progress = getProgress()): ChapterProgress {
  const all = { chapter: '*', total: 0, answered: 0, correct: 0 };
  let pts = 0;
  for (const q of questions) {
    all.total++;
    const st = p.stats[q.id];
    if (st) {
      all.answered++;
      pts += st.last;
    }
  }
  all.correct = all.answered ? pts / all.answered : 0;
  return all;
}

export function resetProgress(): void {
  save(emptyProgress());
}

export function replaceProgress(p: Progress): void {
  save(p);
}

/** Nur für Tests: Zwischenspeicher verwerfen. */
export function _clearCache(): void {
  cache = null;
}
