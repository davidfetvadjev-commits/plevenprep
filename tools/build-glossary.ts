/**
 * Baut public/data/glossary.json aus data-src/glossary/*.json.
 * Fächer, Kapitel und Häufigkeit werden aus der Verwendung in den Fragen abgeleitet
 * (glossary[] jeder Frage), damit „Mehr Fragen zu diesem Thema“ immer passt.
 *
 *   npm run build:glossary
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChapterMeta, GlossaryEntry, Question, Subject } from '../src/core/types';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'data-src/glossary');
const DATA = join(ROOT, 'public/data');
const SUBJECTS: Subject[] = ['biology', 'chemistry'];

type Source = Omit<GlossaryEntry, 'subjects' | 'chapters' | 'count'> & { chapters?: string[] };

const read = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

const entries: Source[] = readdirSync(SRC)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .flatMap((f) => read<Source[]>(join(SRC, f)));

// Verwendung in den Fragen
const order = new Map<string, number>();
const usage = new Map<string, { subjects: Set<Subject>; chapters: Set<string>; count: number }>();
for (const subject of SUBJECTS) {
  const manifest = read<{ chapters: ChapterMeta[] }>(join(DATA, subject, 'manifest.json'));
  manifest.chapters.forEach((c) => order.set(c.id, order.size));
  for (const c of manifest.chapters) {
    let qs: Question[] = [];
    try {
      qs = read<Question[]>(join(DATA, subject, 'chapters', `${c.id}.json`));
    } catch {
      continue;
    }
    for (const q of qs)
      for (const id of q.glossary) {
        const u = usage.get(id) ?? { subjects: new Set(), chapters: new Set(), count: 0 };
        u.subjects.add(subject);
        u.chapters.add(q.chapter);
        u.count++;
        usage.set(id, u);
      }
  }
}

const seen = new Set<string>();
const out: GlossaryEntry[] = entries.map((e) => {
  if (seen.has(e.id)) throw new Error(`Glossar: doppelte ID ${e.id}`);
  seen.add(e.id);
  const u = usage.get(e.id);
  const chapters = [...new Set([...(u?.chapters ?? []), ...(e.chapters ?? [])])].sort((a, b) => (order.get(a) ?? 999) - (order.get(b) ?? 999));
  const subjects = SUBJECTS.filter((s) => u?.subjects.has(s) || chapters.some((c) => (s === 'biology' ? c.startsWith('B') : !c.startsWith('B'))));
  return { ...e, subjects, chapters, count: u?.count ?? 0 };
});
out.sort((a, b) => a.en.localeCompare(b.en, 'en', { sensitivity: 'base' }));

writeFileSync(join(DATA, 'glossary.json'), JSON.stringify(out, null, 1) + '\n');
// Begriffe, die nur über antippbare Molekülteile erreichbar sind, gelten als verwendet
let molTerms = new Set<string>();
try {
  const mol = read<Record<string, { groups?: { term: string }[] }>>(join(DATA, 'molecules', 'index.json'));
  molTerms = new Set(Object.values(mol).flatMap((m) => (m.groups ?? []).map((g) => g.term)));
} catch {
  /* Moleküle noch nicht gebaut */
}
const unused = out.filter((e) => e.count === 0 && !molTerms.has(e.id)).map((e) => e.id);
console.log(`glossary: ${out.length} Begriffe (${out.filter((e) => e.subjects.includes('biology')).length} Bio, ${out.filter((e) => e.subjects.includes('chemistry')).length} Chemie)${unused.length ? ` · ungenutzt: ${unused.join(', ')}` : ''}`);
