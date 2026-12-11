/**
 * Baut die neuen (generierten) Fragen aus data-src/generated/<subject>/<Kapitel>.json
 * in public/data/<subject>/chapters/<Kapitel>.json ein. Originalfragen bleiben unangetastet.
 *
 *   npm run build:generated
 *
 * Quellformat (kompakt, ein Array pro Kapitel):
 *   MC:   { n, t, d, q, o: [richtig, falsch1, falsch2, …], de, en, wde: [..], wen: [..] }
 *         → Optionen werden deterministisch gemischt (Seed = ID), die Erklärungen wandern mit.
 *         Mit "a": "C" bleibt die Reihenfolge von o fest, a ist dann die Lösung und
 *         wde/wen erklären die übrigen Optionen in ihrer Reihenfolge.
 *   Kurz: { n, t, d, q, accept?: [..], keywords?: [[..],..], mode?: "self", sample, de, en }
 *   t = Syllabus-Thema, d = Schwierigkeit 1–3, Markup wie in den Originalen.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { termIds } from '../src/core/markup';
import type { Explanation, OptionId, Question, ShortField, Subject } from '../src/core/types';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'data-src/generated');
const OUT = join(ROOT, 'public/data');
const IDS: OptionId[] = ['A', 'B', 'C', 'D'];

interface Src {
  n: number;
  t: string;
  d: 1 | 2 | 3;
  q: string;
  o?: string[];
  a?: OptionId;
  de: string;
  en: string;
  wde?: string[];
  wen?: string[];
  accept?: string[];
  keywords?: string[][];
  mode?: 'auto' | 'self';
  sample?: string;
}

/** kleiner deterministischer Zufall aus einem String */
function seeded(key: string): () => number {
  let h = 2166136261;
  for (const c of key) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function fail(where: string, msg: string): never {
  throw new Error(`${where}: ${msg}`);
}

function expand(subject: Subject, chapter: string, s: Src): Question {
  const prefix = subject === 'biology' ? 'bio' : 'chem';
  const id = `${prefix}-${chapter.toLowerCase()}-g${String(s.n).padStart(2, '0')}`;
  const base = {
    id,
    subject,
    chapter,
    syllabusTopic: s.t,
    difficulty: s.d,
    source: 'generated' as const,
    stem: s.q,
  };
  let q: Question;
  if (s.o) {
    const k = s.o.length;
    if (k < 2 || k > 4) fail(id, '2–4 Optionen');
    if ((s.wde?.length ?? 0) !== k - 1 || (s.wen?.length ?? 0) !== k - 1) fail(id, `wde/wen brauchen je ${k - 1} Einträge`);
    let order: number[]; // order[i] = Index in s.o für Option IDS[i]
    let answer: OptionId;
    let wrongSrc: number[]; // Indizes in s.o, die wde/wen in ihrer Reihenfolge erklären
    if (s.a) {
      order = s.o.map((_, i) => i);
      answer = s.a;
      const ai = IDS.indexOf(s.a);
      if (ai < 0 || ai >= k) fail(id, `Lösung ${s.a} ist keine Option`);
      wrongSrc = order.filter((i) => i !== ai);
    } else {
      const rnd = seeded(id);
      order = s.o.map((_, i) => i);
      for (let i = order.length - 1; i > 0; i--) {
        const j = Math.floor(rnd() * (i + 1));
        [order[i], order[j]] = [order[j], order[i]];
      }
      answer = IDS[order.indexOf(0)];
      wrongSrc = s.o.map((_, i) => i).filter((i) => i !== 0);
    }
    const wrong = (texts: string[]): Partial<Record<OptionId, string>> => {
      const w: Partial<Record<OptionId, string>> = {};
      wrongSrc.forEach((srcIdx, j) => (w[IDS[order.indexOf(srcIdx)]] = texts[j]));
      return w;
    };
    const explanation: Record<'de' | 'en', Explanation> = {
      de: { why: s.de, wrong: wrong(s.wde!) },
      en: { why: s.en, wrong: wrong(s.wen!) },
    };
    q = {
      ...base,
      part: 'A',
      type: 'mc',
      options: order.map((srcIdx, i) => ({ id: IDS[i], text: s.o![srcIdx] })),
      answer,
      shuffle: false,
      explanation,
      glossary: [],
    };
  } else {
    if (!s.sample) fail(id, 'Kurzantwort ohne sample');
    if (!s.accept && !s.keywords && s.mode !== 'self') fail(id, 'Kurzantwort ohne accept/keywords');
    const field: ShortField = {};
    if (s.accept) field.accept = s.accept;
    if (s.keywords) field.keywords = s.keywords;
    q = {
      ...base,
      part: 'B',
      type: 'short',
      shuffle: false,
      short: { mode: s.mode ?? 'auto', fields: [field], sample: s.sample },
      explanation: { de: { why: s.de }, en: { why: s.en } },
      glossary: [],
    };
  }
  const texts = [
    q.stem,
    ...(q.options ?? []).map((o) => o.text),
    q.short?.sample ?? '',
    ...(['de', 'en'] as const).flatMap((l) => [q.explanation[l].why, ...Object.values(q.explanation[l].wrong ?? {})]),
  ];
  q.glossary = [...new Set(texts.flatMap((t) => termIds(t)))].sort();
  return q;
}

let total = 0;
for (const subject of ['biology', 'chemistry'] as Subject[]) {
  const dir = join(SRC, subject);
  if (!existsSync(dir)) continue;
  const manifest = JSON.parse(readFileSync(join(OUT, subject, 'manifest.json'), 'utf8')) as { chapters: { id: string }[] };
  const files = new Set(readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)));
  for (const f of files) if (!manifest.chapters.some((c) => c.id === f)) fail(`${subject}/${f}.json`, 'unbekanntes Kapitel');
  const counts: string[] = [];
  for (const ch of manifest.chapters) {
    const path = join(OUT, subject, 'chapters', `${ch.id}.json`);
    const existing = existsSync(path) ? (JSON.parse(readFileSync(path, 'utf8')) as Question[]) : [];
    const originals = existing.filter((q) => q.source === 'original');
    let generated: Question[] = [];
    if (files.has(ch.id)) {
      const src = JSON.parse(readFileSync(join(dir, `${ch.id}.json`), 'utf8')) as Src[];
      const nums = new Set<number>();
      for (const s of src) {
        if (nums.has(s.n)) fail(`${subject}/${ch.id}`, `Nummer ${s.n} doppelt`);
        nums.add(s.n);
      }
      generated = src.map((s) => expand(subject, ch.id, s));
      counts.push(`${ch.id} ${generated.filter((q) => q.part === 'A').length}+${generated.filter((q) => q.part === 'B').length}`);
    }
    if (!generated.length && !existing.some((q) => q.source === 'generated')) continue;
    writeFileSync(path, JSON.stringify([...originals, ...generated], null, 1) + '\n');
    total += generated.length;
  }
  if (counts.length) console.log(`${subject}: ${counts.join(' · ')}`);
}
console.log(`generated: ${total} neue Fragen eingebaut`);
