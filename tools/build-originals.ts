/**
 * Führt die Originalfragen aus data-src/originals/<subject>-test-N.{base,notes}.json zusammen
 * und schreibt sie in public/data/<subject>/chapters/<ID>.json (neue Fragen bleiben unangetastet)
 * sowie die Test-Manifeste public/data/<subject>/tests/test-N.json.
 *
 *   npm run build:originals
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { moleculeIds, termIds } from '../src/core/markup';
import type { Explanation, Lang, OptionId, Question, ShortSpec, Subject, TestManifest } from '../src/core/types';

const ROOT = new URL('..', import.meta.url).pathname;
const SRC = join(ROOT, 'data-src/originals');
const OUT = join(ROOT, 'public/data');
const IDS: OptionId[] = ['A', 'B', 'C', 'D'];

interface Base {
  n: string;
  stem: string;
  options?: string[];
  statements?: { label: string; text: string }[];
  answer?: OptionId;
  chapter: string;
  topic: string;
  difficulty: 1 | 2 | 3;
  type?: 'mc' | 'mc-combination' | 'short';
  media?: { molecule?: string; scheme?: string };
}

interface Note {
  same?: string;
  answer?: OptionId;
  keyNote?: { de: string; en: string };
  ambiguous?: boolean;
  terms?: Record<string, string>;
  glossary?: string[];
  short?: ShortSpec;
  de?: Partial<Explanation>;
  en?: Partial<Explanation>;
}

const prefix: Record<Subject, string> = { biology: 'bio', chemistry: 'chem' };
const warnings: string[] = [];
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');

function wrap(text: string, phrase: string, id: string): string | null {
  const p = phrase.replace(/\.$/, '');
  const i = text.indexOf(p);
  if (i < 0) return null;
  // nicht innerhalb von bereits gesetztem Markup ersetzen
  const before = text.slice(0, i);
  if ((before.match(/\[\[/g) ?? []).length > (before.match(/\]\]/g) ?? []).length) return null;
  if ((before.match(/\$/g) ?? []).length % 2 === 1) return null;
  return `${before}[[${id}|${p}]]${text.slice(i + p.length)}`;
}

function buildSubject(subject: Subject): void {
  const only = process.env.ONLY_TEST; // z. B. ONLY_TEST=1 zum Testen einzelner Dateien
  const files = readdirSync(SRC).filter(
    (f) => f.startsWith(`${subject}-test-`) && f.endsWith('.base.json') && (!only || f.includes(`-test-${only}.`)),
  );
  const all: Question[] = [];
  const notesById = new Map<string, { note: Note; base: Base }>();
  const tests: TestManifest[] = [];

  for (const file of files.sort()) {
    const t = Number(/test-(\d+)/.exec(file)![1]);
    const base: Base[] = JSON.parse(readFileSync(join(SRC, file), 'utf8'));
    const notesFile = join(SRC, file.replace('.base.json', '.notes.json'));
    const notes: Record<string, Note> = existsSync(notesFile) ? JSON.parse(readFileSync(notesFile, 'utf8')) : {};
    const manifest: TestManifest = { id: `test-${t}`, subject, title: `Mustertest ${t}`, parts: { A: [], B: [] } };

    for (const b of base) {
      const id = `${prefix[subject]}-t${t}-${b.n.toLowerCase().replace(/^([ab])(\d)$/, '$10$2')}`;
      notesById.set(id, { note: notes[b.n] ?? {}, base: b });
      manifest.parts[b.n[0] as 'A' | 'B'].push(id);
    }
    tests.push(manifest);
  }

  // Zweiter Durchlauf: Fragen bauen (jetzt sind alle Notizen für "same"-Verweise bekannt)
  for (const [id, { note, base: b }] of notesById) {
    const t = Number(/-t(\d+)-/.exec(id)![1]);
    const src = note.same ? notesById.get(note.same) : undefined;
    if (note.same && !src) throw new Error(`${id}: same → ${note.same} nicht gefunden`);
    const srcNote = src?.note ?? {};
    const isShort = b.n.startsWith('B');

    let stem = b.stem;
    let options = b.options?.slice();
    const statements = b.statements?.map((s) => ({ ...s }));
    const termMap = { ...(srcNote.terms ?? {}), ...(note.terms ?? {}) };
    for (const [phrase, termId] of Object.entries(termMap)) {
      let done = false;
      const s2 = wrap(stem, phrase, termId);
      if (s2) {
        stem = s2;
        done = true;
      }
      if (!done && options) {
        const exact = options.findIndex((o) => o === phrase || o === phrase.replace(/\.$/, ''));
        const idx = exact >= 0 ? exact : options.findIndex((o) => wrap(o, phrase, termId) !== null);
        if (idx >= 0) {
          options[idx] = wrap(options[idx], phrase, termId)!;
          done = true;
        }
      }
      if (!done && statements) {
        for (const st of statements) {
          const w = wrap(st.text, phrase, termId);
          if (w) {
            st.text = w;
            done = true;
            break;
          }
        }
      }
      if (!done && !note.same) warnings.push(`${id}: Begriff „${phrase}“ nicht im Text gefunden`);
    }

    const answer = note.answer ?? b.answer;
    const explanation = {} as Record<Lang, Explanation>;
    for (const lang of ['de', 'en'] as Lang[]) {
      const own = note[lang] ?? {};
      const inherited = srcNote[lang] ?? {};
      const why = own.why ?? inherited.why;
      if (!why) throw new Error(`${id}: Erklärung (${lang}) fehlt`);
      const wrong: Partial<Record<OptionId, string>> = {};
      if (options && src) {
        // Notizen der Quellfrage über den Optionstext zuordnen (Optionen sind oft umsortiert)
        options.forEach((o, i) => {
          const j = src.base.options?.findIndex((so) => norm(so) === norm(o.replace(/\[\[[a-z0-9-]+\|([^\]]+)\]\]/g, '$1')));
          if (j !== undefined && j >= 0 && inherited.wrong?.[IDS[j]]) wrong[IDS[i]] = inherited.wrong[IDS[j]];
        });
      }
      Object.assign(wrong, own.wrong ?? {});
      if (answer) delete wrong[answer];
      if (options) {
        options.forEach((_, i) => {
          if (IDS[i] !== answer && !wrong[IDS[i]]) warnings.push(`${id}: keine Erklärung für Distraktor ${IDS[i]} (${lang})`);
        });
      }
      explanation[lang] = options ? { why, wrong } : { why };
    }

    const short = note.short ?? srcNote.short;
    if (isShort && !short) throw new Error(`${id}: Kurzantwort-Spezifikation fehlt`);

    const q: Question = {
      id,
      subject,
      part: isShort ? 'B' : 'A',
      type: isShort ? 'short' : (b.type ?? 'mc'),
      chapter: b.chapter,
      syllabusTopic: b.topic,
      difficulty: b.difficulty,
      source: 'original',
      origin: {
        test: t,
        number: b.n,
        ...(note.same ? { variantGroup: note.same } : [...notesById.values()].some((x) => x.note.same === id) ? { variantGroup: id } : {}),
        ...(note.keyNote ? { keyNote: note.keyNote } : {}),
        ...(note.ambiguous ? { ambiguous: true } : {}),
      },
      stem,
      ...(statements ? { statements } : {}),
      ...(options ? { options: options.map((text, i) => ({ id: IDS[i], text })) } : {}),
      ...(answer ? { answer } : {}),
      shuffle: false,
      ...(b.media ? { media: b.media } : {}),
      ...(short ? { short } : {}),
      explanation,
      glossary: [],
    };
    const texts = [
      q.stem,
      ...(q.options?.map((o) => o.text) ?? []),
      ...(q.statements?.map((s) => s.text) ?? []),
      q.short?.sample ?? '',
      ...(['de', 'en'] as Lang[]).flatMap((l) => [q.explanation[l].why, ...Object.values(q.explanation[l].wrong ?? {})]),
    ];
    q.glossary = [...new Set([...texts.flatMap(termIds), ...(srcNote.glossary ?? []), ...(note.glossary ?? [])])].sort();
    const mols = texts.flatMap(moleculeIds);
    if (mols.length && !q.media) q.media = {};
    all.push(q);
  }

  // Kapiteldateien schreiben (neue Fragen behalten)
  const manifest = JSON.parse(readFileSync(join(OUT, subject, 'manifest.json'), 'utf8')) as { chapters: { id: string }[] };
  for (const ch of manifest.chapters) {
    const path = join(OUT, subject, 'chapters', `${ch.id}.json`);
    const existing: Question[] = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : [];
    const generated = existing.filter((q) => q.source !== 'original');
    const originals = all.filter((q) => q.chapter === ch.id).sort((a, b) => a.id.localeCompare(b.id));
    writeFileSync(path, JSON.stringify([...originals, ...generated], null, 1) + '\n');
  }
  const unknown = all.filter((q) => !manifest.chapters.some((c) => c.id === q.chapter));
  if (unknown.length) throw new Error(`Unbekannte Kapitel: ${unknown.map((q) => `${q.id}→${q.chapter}`).join(', ')}`);
  for (const t of tests) writeFileSync(join(OUT, subject, 'tests', `${t.id}.json`), JSON.stringify(t, null, 1) + '\n');
  console.log(`${subject}: ${all.length} Originalfragen aus ${tests.length} Test(s) geschrieben`);
}

const which = process.argv[2] as Subject | undefined;
for (const s of ['biology', 'chemistry'] as Subject[]) {
  if (which && which !== s) continue;
  if (!readdirSync(SRC).some((f) => f.startsWith(`${s}-test-`))) continue;
  buildSubject(s);
}
if (warnings.length) {
  console.warn(`\n${warnings.length} Hinweis(e):`);
  for (const w of warnings) console.warn('  · ' + w);
}
