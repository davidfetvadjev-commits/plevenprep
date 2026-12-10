import type { AnswerRecord, OptionId, Part, Question, Score, Subject } from './types';

export interface SessionItem {
  qid: string;
  part: Part;
  /** Anzeige-Reihenfolge der Optionen (IDs), falls gemischt */
  order?: OptionId[];
}

export interface Session {
  id: string;
  subject: Subject;
  title: string;
  mode: 'test' | 'exam' | 'mc' | 'short' | 'chapter' | 'errors' | 'retry';
  items: SessionItem[];
  answers: Record<string, AnswerRecord>;
  index: number;
  /** true, wenn vor dem aktuellen Index die A→B-Zwischenkarte bestätigt wurde */
  breakSeen: boolean;
  feedback: 'instant' | 'end';
  startedAt: number;
  finishedAt?: number;
  timerMinutes?: number;
  /** Zeitpunkt (ms), zu dem die Zeit abläuft – nur mit Timer */
  deadline?: number;
  /** true, wenn der Durchgang durch Zeitablauf beendet wurde */
  timeUp?: boolean;
  /** Hinweis beim Start (z. B. zu wenige Fragen für den Filter) */
  note?: string;
  /** IDs, deren Ergebnis bereits in den Lernfortschritt übernommen wurde */
  recorded?: string[];
}

const KEY = 'helixa:v1:session';

export function saveSession(s: Session | null): void {
  try {
    if (s) localStorage.setItem(KEY, JSON.stringify(s));
    else localStorage.removeItem(KEY);
  } catch {
    /* Speicher voll oder privat – Sitzung bleibt im Speicher */
  }
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function newSession(init: Omit<Session, 'id' | 'answers' | 'index' | 'breakSeen' | 'startedAt'>): Session {
  const now = Date.now();
  return {
    ...init,
    id: Math.random().toString(36).slice(2, 10),
    answers: {},
    index: 0,
    breakSeen: false,
    startedAt: now,
    ...(init.timerMinutes ? { deadline: now + init.timerMinutes * 60_000 } : {}),
  };
}

/** Startet einen neuen Durchgang und öffnet das Quiz. Ein angefangener Durchgang wird nur nach Rückfrage ersetzt. */
export function startSession(init: Parameters<typeof newSession>[0]): boolean {
  const running = loadSession();
  if (running && !running.finishedAt && Object.keys(running.answers).length > 0) {
    if (!confirm(`Du hast einen angefangenen Durchgang („${running.title}“). Verwerfen und neu starten?`)) return false;
  }
  saveSession(newSession(init));
  location.hash = '#/quiz';
  return true;
}

/** Fragen mit offener Selbstbewertung */
export function pendingIds(s: Session): string[] {
  return s.items.filter((i) => s.answers[i.qid]?.pending).map((i) => i.qid);
}

/** Partzähler wie im Test: „A 12/40“. */
export function counter(s: Session): { part: Part; n: number; of: number } {
  const item = s.items[Math.min(s.index, s.items.length - 1)];
  const same = s.items.filter((i) => i.part === item.part);
  return { part: item.part, n: same.indexOf(item) + 1, of: same.length };
}

export function needsPartBreak(s: Session): boolean {
  if (s.breakSeen || s.index === 0) return false;
  const prev = s.items[s.index - 1];
  const cur = s.items[s.index];
  return !!prev && !!cur && prev.part === 'A' && cur.part === 'B';
}

export function scoreMc(q: Question, choice: OptionId | undefined): Score {
  return choice !== undefined && choice === q.answer ? 1 : 0;
}

export interface PartResult {
  part: Part;
  points: number;
  max: number;
}

export interface Summary {
  total: number;
  max: number;
  parts: PartResult[];
  chapters: { chapter: string; points: number; max: number }[];
  mistakes: AnswerRecord[];
}

export function summarize(s: Session, questions: Map<string, Question>): Summary {
  const parts = new Map<Part, PartResult>();
  const chapters = new Map<string, { chapter: string; points: number; max: number }>();
  const mistakes: AnswerRecord[] = [];
  let total = 0;
  for (const item of s.items) {
    const q = questions.get(item.qid);
    if (!q) continue;
    const rec = s.answers[item.qid];
    const pts = rec?.score ?? 0;
    total += pts;
    const p = parts.get(item.part) ?? { part: item.part, points: 0, max: 0 };
    p.points += pts;
    p.max += 1;
    parts.set(item.part, p);
    const c = chapters.get(q.chapter) ?? { chapter: q.chapter, points: 0, max: 0 };
    c.points += pts;
    c.max += 1;
    chapters.set(q.chapter, c);
    if (pts < 1) mistakes.push(rec ?? { qid: item.qid, score: 0 });
  }
  return {
    total,
    max: s.items.length,
    parts: [...parts.values()].sort((a, b) => a.part.localeCompare(b.part)),
    chapters: [...chapters.values()].sort((a, b) => a.chapter.localeCompare(b.chapter)),
    mistakes,
  };
}

/** Fisher-Yates */
export function shuffled<T>(arr: T[], rnd: () => number = Math.random): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}
