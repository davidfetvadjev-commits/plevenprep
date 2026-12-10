import type { ChapterMeta, Part, Question, Subject } from './types';

/**
 * Prüfungssimulation: zieht Fragen nach der Themenverteilung der Mustertests
 * (docs/exam-analysis.md, Abschnitte 2.3, 2.4, 4.2, 4.4).
 */

export type SourceFilter = 'original' | 'generated' | 'both';
export type Distribution = 'sample' | 'syllabus';

/** count Fragen aus der Vereinigung der Kapitel ziehen */
export interface Slot {
  chapters: string[];
  count: number;
}

export interface Blueprint {
  A: Slot[];
  B: Slot[];
  /** weiche Vorgaben für Teil A: mindestens n Fragen mit dieser Eigenschaft (falls im Pool vorhanden) */
  prefer?: { kind: 'combination' | 'figure'; min: number; chapters: string[] }[];
}

const s = (chapters: string | string[], count = 1): Slot => ({ chapters: Array.isArray(chapters) ? chapters : [chapters], count });
const range = (prefix: string, from: number, to: number) =>
  Array.from({ length: to - from + 1 }, (_, i) => `${prefix}${String(from + i).padStart(2, '0')}`);

// Biologie Teil A: Ø der 4 Mustertests, gerundet auf 40 (Abschnitt 2.4)
const BIO_A_SAMPLE: Slot[] = [
  s('B02', 5), s('B24', 5), s('B20', 5), s('B15', 4), s('B21', 4), s('B03', 3), s('B23', 2), s('B06', 2),
  s('B05'), s('B08'), s('B13'), s('B17'), s('B18'), s('B22'), s('B07'), s('B09'),
  s(['B01', 'B04', 'B10', 'B12'], 2),
];
// „ganzer Syllabus“: 6 Plätze wandern von den größten Blöcken zu Kapiteln, die in den Mustertests nie vorkamen
const BIO_A_SYLLABUS: Slot[] = [
  s('B02', 4), s('B24', 4), s('B20', 4), s('B15', 3), s('B21', 3), s('B03', 2), s('B23', 2), s('B06', 2),
  s('B05'), s('B08'), s('B13'), s('B17'), s('B18'), s('B22'), s('B07'), s('B09'),
  s(['B01', 'B04', 'B10', 'B12'], 2),
  s('B11'), s('B14'), s('B16'), s('B19'), s('B10'), s('B12'),
];
// Biologie Teil B: festes Positionsmuster B1–B5 (Abschnitt 2.3)
const BIO_B: Slot[] = [s(range('B', 2, 6)), s(range('B', 5, 14)), s(range('B', 15, 22)), s(range('B', 15, 23)), s('B24')];

// Chemie Teil A: 21 allgemein + 19 organisch wie im Mustertest (Abschnitt 4.2)
const CHEM_A_GENERAL_SAMPLE: Slot[] = [
  s('C01', 3), s('C03'), s('C04', 2), s('C05', 4), s('C06', 3), s('C07'), s('C08', 2), s('C11'), s('C12', 2), s('C13'), s('C14'),
];
const CHEM_A_GENERAL_SYLLABUS: Slot[] = [
  s('C01', 2), s('C02'), s('C03'), s('C04', 2), s('C05', 3), s('C06', 2), s('C07'), s('C08'), s('C09'), s('C10'),
  s('C11'), s('C12'), s('C13'), s('C14'), s('C15'), s('C16'),
];
const CHEM_A_ORGANIC: Slot[] = [
  s('O01'), s('O02'), s('O03', 3), s('O04'), s('O05', 2), s('O06', 2), s('O07', 3), s('O08'), s('O09', 3), s('O10', 2),
];
// Chemie Teil B: Redox · Kc · Formeln/Nomenklatur · Reaktion ergänzen + benennen (Abschnitt 4.4)
const CHEM_B: Slot[] = [s('C06'), s('C08'), s(range('O', 2, 9)), s(range('O', 3, 10))];
const CHEM_PREFER: Blueprint['prefer'] = [
  { kind: 'combination', min: 2, chapters: range('C', 1, 16) },
  { kind: 'combination', min: 2, chapters: range('O', 1, 10) },
  { kind: 'figure', min: 2, chapters: range('O', 1, 10) },
];

export function blueprintFor(subject: Subject, dist: Distribution): Blueprint {
  if (subject === 'biology') return { A: dist === 'syllabus' ? BIO_A_SYLLABUS : BIO_A_SAMPLE, B: BIO_B };
  return {
    A: [...(dist === 'syllabus' ? CHEM_A_GENERAL_SYLLABUS : CHEM_A_GENERAL_SAMPLE), ...CHEM_A_ORGANIC],
    B: CHEM_B,
    prefer: CHEM_PREFER,
  };
}

export const slotTotal = (slots: Slot[]) => slots.reduce((n, x) => n + x.count, 0);

// ---------- Hilfen ----------

/** Deterministischer Zufall (für Tests und reproduzierbare Ziehungen). */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(arr: T[], rnd: () => number): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Wortgleiche/abgewandelte Fragen aus verschiedenen Tests bilden eine Gruppe – höchstens eine pro Durchgang. */
export const variantKey = (q: Question) => q.origin?.variantGroup ?? q.id;

export function filterSource(questions: Iterable<Question>, f: SourceFilter): Question[] {
  return [...questions].filter((q) => f === 'both' || q.source === f);
}

const isCombination = (q: Question) => q.type === 'mc-combination';
const hasFigure = (q: Question) =>
  !!q.media?.molecule || !!q.media?.scheme || [q.stem, ...(q.options?.map((o) => o.text) ?? [])].some((t) => t.includes('{{mol:'));

/** Zufällige Auswahl ohne doppelte Variantengruppen. */
export function drawRandom(pool: Question[], n: number, rnd: () => number, used = new Set<string>()): Question[] {
  const out: Question[] = [];
  for (const q of shuffle(pool, rnd)) {
    if (out.length >= n) break;
    const k = variantKey(q);
    if (used.has(k)) continue;
    used.add(k);
    out.push(q);
  }
  return out;
}

export interface ExamDraw {
  A: Question[];
  B: Question[];
  /** Anzahl der Plätze, für die kein passender Fragenpool mehr vorhanden war */
  missing: { A: number; B: number };
}

/**
 * Zieht eine Prüfung nach Blueprint. Reicht ein Kapitel nicht aus, springen die im Syllabus
 * benachbarten Kapitel ein (bei Chemie innerhalb von allgemein/organisch), danach beliebige.
 */
export function drawExam(
  bp: Blueprint,
  pool: Question[],
  chapters: ChapterMeta[],
  rnd: () => number,
): ExamDraw {
  const order = new Map(chapters.map((c, i) => [c.id, i]));
  const section = new Map(chapters.map((c) => [c.id, c.section ?? '']));
  const used = new Set<string>();
  const result: ExamDraw = { A: [], B: [], missing: { A: 0, B: 0 } };

  for (const part of ['A', 'B'] as Part[]) {
    const partPool = pool.filter((q) => q.part === part);
    const picked: Question[] = [];
    for (const slot of bp[part]) {
      let got = drawRandom(partPool.filter((q) => slot.chapters.includes(q.chapter)), slot.count, rnd, used);
      if (got.length < slot.count) {
        // Nachbarkapitel nach Abstand in der Syllabus-Reihenfolge
        const centre = Math.min(...slot.chapters.map((c) => order.get(c) ?? 0));
        const sec = section.get(slot.chapters[0]);
        const byDistance = [...new Set(partPool.map((q) => q.chapter))]
          .filter((c) => !slot.chapters.includes(c))
          .sort((a, b) => {
            const sa = section.get(a) === sec ? 0 : 1000;
            const sb = section.get(b) === sec ? 0 : 1000;
            return sa + Math.abs((order.get(a) ?? 0) - centre) - (sb + Math.abs((order.get(b) ?? 0) - centre));
          });
        for (const c of byDistance) {
          if (got.length >= slot.count) break;
          got = got.concat(drawRandom(partPool.filter((q) => q.chapter === c), slot.count - got.length, rnd, used));
        }
      }
      result.missing[part] += slot.count - got.length;
      picked.push(...got);
    }
    if (part === 'A') for (const pref of bp.prefer ?? []) applyPreference(picked, partPool, pref, used, rnd);
    // Teil A wie im Original nach Syllabus-Reihenfolge; Teil B behält die Positionsfolge der Slots
    result[part] =
      part === 'A'
        ? picked
            .map((q, i) => ({ q, k: (order.get(q.chapter) ?? 0) * 1000 + i }))
            .sort((x, y) => x.k - y.k)
            .map((x) => x.q)
        : picked;
  }
  return result;
}

/** Tauscht innerhalb desselben Kapitels, bis die Mindestzahl erreicht ist (sofern möglich). */
function applyPreference(
  picked: Question[],
  pool: Question[],
  pref: NonNullable<Blueprint['prefer']>[number],
  used: Set<string>,
  rnd: () => number,
): void {
  const test = pref.kind === 'combination' ? isCombination : hasFigure;
  let have = picked.filter((q) => pref.chapters.includes(q.chapter) && test(q)).length;
  if (have >= pref.min) return;
  const candidates = shuffle(
    pool.filter((q) => pref.chapters.includes(q.chapter) && test(q) && !used.has(variantKey(q))),
    rnd,
  );
  for (const c of candidates) {
    if (have >= pref.min) break;
    if (used.has(variantKey(c))) continue;
    const idx = picked.findIndex((q) => q.chapter === c.chapter && !isCombination(q) && !hasFigure(q));
    if (idx < 0) continue;
    used.delete(variantKey(picked[idx]));
    used.add(variantKey(c));
    picked[idx] = c;
    have++;
  }
}
