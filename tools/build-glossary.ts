/**
 * Baut public/data/glossary.json aus data-src/glossary/*.json.
 * Fächer, Kapitel und Häufigkeit werden aus der Verwendung in den Fragen abgeleitet
 * (glossary[] jeder Frage), damit „Mehr Fragen zu diesem Thema“ immer passt.
 *
 *   npm run build:glossary
 */
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { ChapterMeta, EtymLang, Etymology, GlossaryEntry, Question, Subject } from '../src/core/types';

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

// Wortherkunft: kompakte Quelle 'sprache|wort|umschrift|DE|EN', führendes '<' = „von …“
const LANGS: EtymLang[] = ['la', 'grc', 'ar', 'fr', 'non', 'sa'];
const etymSrc = read<Record<string, { p: string[]; n?: { de: string; en: string } } | string>>(join(ROOT, 'data-src/etymology.json'));
const etym = new Map<string, Etymology>();
for (const [id, v] of Object.entries(etymSrc)) {
  if (id.startsWith('_') || typeof v === 'string') continue;
  const parts = v.p.map((raw) => {
    const from = raw.startsWith('<');
    const f = (from ? raw.slice(1) : raw).split('|');
    if (f.length !== 5) throw new Error(`Wortherkunft ${id}: Teil braucht 5 Felder: ${raw}`);
    const [lang, word, tr, de, en] = f.map((x) => x.trim());
    if (!LANGS.includes(lang as EtymLang)) throw new Error(`Wortherkunft ${id}: unbekannte Sprache ${lang}`);
    if (!word || !de || !en) throw new Error(`Wortherkunft ${id}: Wort oder Bedeutung fehlt: ${raw}`);
    if ((lang === 'grc' || lang === 'ar') && !tr) throw new Error(`Wortherkunft ${id}: Umschrift fehlt: ${raw}`);
    return { lang: lang as EtymLang, word, ...(tr ? { tr } : {}), de, en, ...(from ? { from } : {}) };
  });
  if (!parts.length && !v.n) throw new Error(`Wortherkunft ${id}: leer`);
  if (parts[0]?.from) throw new Error(`Wortherkunft ${id}: erster Teil kann nicht „von“ sein`);
  etym.set(id, { parts, ...(v.n ? { note: v.n } : {}) });
}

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
  const et = etym.get(e.id);
  return { ...e, ...(et ? { etym: et } : {}), subjects, chapters, count: u?.count ?? 0 };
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
const unknownEtym = [...etym.keys()].filter((id) => !seen.has(id));
if (unknownEtym.length) throw new Error(`Wortherkunft für unbekannte Begriffe: ${unknownEtym.join(', ')}`);
const unused = out.filter((e) => e.count === 0 && !molTerms.has(e.id)).map((e) => e.id);
console.log(`glossary: ${out.length} Begriffe (${out.filter((e) => e.subjects.includes('biology')).length} Bio, ${out.filter((e) => e.subjects.includes('chemistry')).length} Chemie, ${etym.size} mit Wortherkunft)${unused.length ? ` · ungenutzt: ${unused.join(', ')}` : ''}`);
