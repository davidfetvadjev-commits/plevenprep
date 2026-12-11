/**
 * Prüft alle Daten unter public/data gegen das Schema und auf inhaltliche Konsistenz.
 *
 *   npm run validate            Fehler → Exit-Code 1, Hinweise nur als Ausgabe
 *   npm run validate -- --stats zusätzlich Statistik pro Kapitel
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { moleculeIds, plainText, termIds } from '../src/core/markup';
import type { Question, Subject } from '../src/core/types';

const ROOT = new URL('..', import.meta.url).pathname;
const DATA = join(ROOT, 'public/data');
const errors: string[] = [];
const warnings: string[] = [];
const err = (m: string) => errors.push(m);
const warn = (m: string) => warnings.push(m);

const OptionId = z.enum(['A', 'B', 'C', 'D']);
const Text = z.string().min(1);
const Explanation = z.object({ why: Text, wrong: z.record(OptionId, Text).optional() }).strict();
const ShortField = z
  .object({
    label: z.string().optional(),
    accept: z.array(Text).min(1).optional(),
    keywords: z.array(z.array(Text).min(1)).min(1).optional(),
  })
  .strict();
const QuestionSchema = z
  .object({
    id: z.string().regex(/^(bio|chem)-[a-z0-9-]+$/),
    subject: z.enum(['biology', 'chemistry']),
    part: z.enum(['A', 'B']),
    type: z.enum(['mc', 'mc-combination', 'short']),
    chapter: z.string().regex(/^[BCO]\d\d$/),
    syllabusTopic: Text,
    difficulty: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    source: z.enum(['original', 'generated']),
    origin: z
      .object({
        test: z.number().int().positive(),
        number: z.string().regex(/^[AB]\d{1,2}$/),
        variantGroup: z.string().optional(),
        keyNote: z.object({ de: Text, en: Text }).strict().optional(),
        ambiguous: z.boolean().optional(),
      })
      .strict()
      .optional(),
    stem: Text,
    statements: z.array(z.object({ label: Text, text: Text }).strict()).min(2).optional(),
    options: z.array(z.object({ id: OptionId, text: Text }).strict()).min(2).max(4).optional(),
    answer: OptionId.optional(),
    shuffle: z.boolean().optional(),
    media: z.object({ molecule: Text.optional(), scheme: Text.optional() }).strict().optional(),
    short: z
      .object({ mode: z.enum(['auto', 'self']), fields: z.array(ShortField).min(1), sample: Text })
      .strict()
      .optional(),
    explanation: z.object({ de: Explanation, en: Explanation }).strict(),
    glossary: z.array(z.string()),
  })
  .strict();

const ChapterMeta = z
  .object({
    id: z.string(),
    subject: z.enum(['biology', 'chemistry']),
    section: z.enum(['general', 'organic']).optional(),
    title: z.object({ de: Text, en: Text }),
    syllabusTopics: z.array(Text).min(1),
  })
  .strict();
const Manifest = z
  .object({
    subject: z.enum(['biology', 'chemistry']),
    title: z.object({ de: Text, en: Text }),
    chapters: z.array(ChapterMeta).min(1),
    tests: z.array(z.object({ id: Text, title: Text, file: Text }).strict()),
  })
  .strict();
const TestManifest = z
  .object({ id: Text, subject: z.enum(['biology', 'chemistry']), title: Text, parts: z.object({ A: z.array(Text), B: z.array(Text) }).strict() })
  .strict();

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch (e) {
    err(`${path}: kein gültiges JSON (${(e as Error).message})`);
    return undefined;
  }
}

function zodIssues(where: string, r: z.SafeParseReturnType<unknown, unknown>): boolean {
  if (r.success) return true;
  for (const i of r.error.issues) err(`${where}: ${i.path.join('.') || '(Wurzel)'} – ${i.message}`);
  return false;
}

/** Markup-Syntax: $…$ paarweise, [[…]] geschlossen, keine leeren Begriffe. */
function checkMarkup(where: string, text: string): void {
  const withoutTerms = text.replace(/\[\[[^\]]*\]\]/g, (m) => m.replace(/\$[^$]*\$/g, ''));
  if ((withoutTerms.match(/\$/g) ?? []).length % 2) err(`${where}: ungerade Anzahl $ (Formel nicht geschlossen)`);
  if ((text.match(/\[\[/g) ?? []).length !== (text.match(/\]\]/g) ?? []).length) err(`${where}: [[ … ]] nicht geschlossen`);
  if (/\[\[\s*[|\]]/.test(text)) err(`${where}: leerer Glossarbegriff`);
  if (/\[\[[^\]|]*[A-Z_ ][^\]|]*(\||\]\])/.test(text)) err(`${where}: Glossar-ID muss kebab-case sein`);
}

const molecules = new Set(
  existsSync(join(DATA, 'molecules')) ? readdirSync(join(DATA, 'molecules')).filter((f) => f.endsWith('.svg')).map((f) => f.slice(0, -4)) : [],
);
// Molekül-Index: Gruppen → Glossarbegriffe (für die Prüfung unten)
const molIndexPath = join(DATA, 'molecules', 'index.json');
const molIndex = (existsSync(molIndexPath) ? readJson(molIndexPath) : {}) as Record<string, { kind: string; exam?: boolean; groups?: { term: string }[]; parts?: string[] }>;
const termsInMolecules = new Set(Object.values(molIndex).flatMap((m) => (m.groups ?? []).map((g) => g.term)));
const glossaryPath = join(DATA, 'glossary.json');
const glossary: Set<string> | null = existsSync(glossaryPath)
  ? new Set(((readJson(glossaryPath) as { id: string }[] | undefined) ?? []).map((g) => g.id))
  : null;
const missingTerms = new Map<string, number>();
const norm = (s: string) => plainText(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const showStats = process.argv.includes('--stats');

let total = 0;
for (const subject of ['biology', 'chemistry'] as Subject[]) {
  const dir = join(DATA, subject);
  const mRaw = readJson(join(dir, 'manifest.json'));
  if (!zodIssues(`${subject}/manifest.json`, Manifest.safeParse(mRaw))) continue;
  const manifest = Manifest.parse(mRaw);
  const byId = new Map<string, Question>();
  const originalsStems = new Map<string, string>();

  for (const ch of manifest.chapters) {
    const path = join(dir, 'chapters', `${ch.id}.json`);
    if (!existsSync(path)) {
      warn(`${subject}/${ch.id}: Kapiteldatei fehlt`);
      continue;
    }
    const raw = readJson(path);
    if (!Array.isArray(raw)) {
      err(`${subject}/${ch.id}.json: muss ein Array sein`);
      continue;
    }
    raw.forEach((qRaw, idx) => {
      const where = `${subject}/${ch.id}#${(qRaw as { id?: string })?.id ?? idx}`;
      if (!zodIssues(where, QuestionSchema.safeParse(qRaw))) return;
      const q = qRaw as Question;
      if (byId.has(q.id)) err(`${where}: doppelte ID`);
      byId.set(q.id, q);
      if (q.subject !== subject) err(`${where}: subject ≠ ${subject}`);
      if (q.chapter !== ch.id) err(`${where}: chapter ${q.chapter} liegt in Datei ${ch.id}`);
      if (!ch.syllabusTopics.includes(q.syllabusTopic)) err(`${where}: Syllabus-Thema ${q.syllabusTopic} gehört nicht zu ${ch.id}`);
      if (q.source === 'original' && !q.origin) err(`${where}: Originalfrage ohne origin`);

      // Typ-spezifische Regeln
      if (q.type === 'short') {
        if (q.part !== 'B') err(`${where}: Kurzantwort muss Teil B sein`);
        if (!q.short) err(`${where}: short-Spezifikation fehlt`);
        if (q.options || q.answer) err(`${where}: Kurzantwort darf keine Optionen/Lösung haben`);
        if (q.short?.mode === 'auto' && q.short.fields.some((f) => !f.accept && !f.keywords))
          err(`${where}: auto-Feld ohne accept/keywords`);
        if (q.short && q.short.fields.length > 1 && q.short.fields.some((f) => !f.label))
          err(`${where}: mehrere Felder brauchen je ein label`);
      } else {
        if (q.part !== 'A') err(`${where}: MC muss Teil A sein`);
        if (!q.options || !q.answer) err(`${where}: Optionen oder Lösung fehlen`);
        if (q.options) {
          q.options.forEach((o, i) => o.id !== 'ABCD'[i] && err(`${where}: Options-IDs müssen A, B, C … lauten`));
          if (q.answer && !q.options.some((o) => o.id === q.answer)) err(`${where}: Lösung ${q.answer} ist keine Option`);
          const texts = q.options.map((o) => norm(o.text) || o.text);
          if (new Set(texts).size !== texts.length) err(`${where}: doppelte Optionstexte`);
          for (const lang of ['de', 'en'] as const) {
            const wrong = q.explanation[lang].wrong ?? {};
            if (q.answer && wrong[q.answer]) err(`${where}: Erklärung (${lang}) erklärt die richtige Option als falsch`);
            for (const o of q.options)
              if (o.id !== q.answer && !wrong[o.id]) err(`${where}: Distraktor ${o.id} ohne Erklärung (${lang})`);
          }
        }
        if (q.type === 'mc-combination' && !q.statements) err(`${where}: Kombinationsfrage ohne statements`);
      }

      // Texte: Markup, Glossar, Moleküle
      const texts: [string, string][] = [
        ['stem', q.stem],
        ...(q.options ?? []).map((o): [string, string] => [`option ${o.id}`, o.text]),
        ...(q.statements ?? []).map((s): [string, string] => [`statement ${s.label}`, s.text]),
        ...(q.short ? ([['sample', q.short.sample]] as [string, string][]) : []),
        ...(['de', 'en'] as const).flatMap((l): [string, string][] => [
          [`why.${l}`, q.explanation[l].why],
          ...Object.entries(q.explanation[l].wrong ?? {}).map(([k, v]): [string, string] => [`wrong.${l}.${k}`, v]),
        ]),
      ];
      const usedTerms = new Set<string>();
      for (const [label, t] of texts) {
        checkMarkup(`${where} ${label}`, t);
        termIds(t).forEach((id) => usedTerms.add(id));
        for (const m of moleculeIds(t)) if (!molecules.has(m)) err(`${where} ${label}: Molekül ${m}.svg fehlt`);
      }
      for (const m of [q.media?.molecule, q.media?.scheme]) if (m && !molecules.has(m)) err(`${where}: Abbildung ${m}.svg fehlt`);
      for (const id of usedTerms) if (!q.glossary.includes(id)) err(`${where}: Begriff ${id} fehlt in glossary[]`);
      if (glossary) for (const id of q.glossary) if (!glossary.has(id)) missingTerms.set(id, (missingTerms.get(id) ?? 0) + 1);

      if (q.source === 'original') originalsStems.set(norm(q.stem), q.id);
    });
  }

  // Neue Fragen dürfen Originale nicht wortgleich übernehmen
  const generatedStems = new Map<string, string>();
  for (const q of byId.values()) {
    if (q.source !== 'generated') continue;
    const key = norm(q.stem);
    if (originalsStems.has(key)) err(`${q.id}: Fragestamm wortgleich mit Original ${originalsStems.get(key)}`);
    if (generatedStems.has(key)) err(`${q.id}: Fragestamm doppelt (wie ${generatedStems.get(key)})`);
    generatedStems.set(key, q.id);
  }

  // Test-Manifeste
  for (const t of manifest.tests) {
    const raw = readJson(join(dir, 'tests', t.file));
    if (!zodIssues(`${subject}/tests/${t.file}`, TestManifest.safeParse(raw))) continue;
    const tm = TestManifest.parse(raw);
    for (const part of ['A', 'B'] as const)
      for (const id of tm.parts[part]) {
        const q = byId.get(id);
        if (!q) err(`${subject}/${t.file}: Frage ${id} existiert nicht`);
        else if (q.part !== part) err(`${subject}/${t.file}: ${id} steht in Teil ${part}, ist aber Teil ${q.part}`);
      }
    const expect = subject === 'biology' ? [40, 5] : [40, 4];
    if (tm.parts.A.length !== expect[0] || tm.parts.B.length !== expect[1])
      err(`${subject}/${t.file}: erwartet ${expect[0]} + ${expect[1]} Fragen, gefunden ${tm.parts.A.length} + ${tm.parts.B.length}`);
  }

  // Varianten-Gruppen zeigen auf existierende Fragen
  for (const q of byId.values()) {
    const g = q.origin?.variantGroup;
    if (g && !byId.has(g)) err(`${q.id}: variantGroup ${g} existiert nicht`);
  }

  total += byId.size;
  const all = [...byId.values()];
  const count = (f: (q: Question) => boolean) => all.filter(f).length;
  console.log(
    `${subject}: ${all.length} Fragen (${count((q) => q.source === 'original')} Original, ${count((q) => q.source === 'generated')} neu; ` +
      `${count((q) => q.part === 'A')} MC, ${count((q) => q.part === 'B')} Kurzantwort)`,
  );
  if (showStats) {
    for (const ch of manifest.chapters) {
      const qs = all.filter((q) => q.chapter === ch.id);
      const gen = qs.filter((q) => q.source === 'generated');
      console.log(
        `  ${ch.id} ${ch.title.de.padEnd(44)} orig ${String(qs.length - gen.length).padStart(3)} · neu MC ${String(gen.filter((q) => q.part === 'A').length).padStart(2)}/15 · KA ${gen.filter((q) => q.part === 'B').length}/3`,
      );
    }
  }
}

if (glossary === null) console.log('Glossar: public/data/glossary.json fehlt noch (Phase c) – Begriffe werden nicht geprüft.');
else {
  if (missingTerms.size)
    err(`Glossar: ${missingTerms.size} Begriff(e) fehlen in glossary.json: ${[...missingTerms.keys()].sort().join(', ')}`);
  // Glossar-Einträge selbst
  const GlossaryEntry = z
    .object({
      id: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/),
      en: z.string().min(1),
      de: z.string().min(1),
      def: z.object({ de: z.string().min(60).max(600), en: z.string().min(60).max(600) }),
      formula: z.string().optional(),
      molecule: z.string().optional(),
      related: z.array(z.string()).optional(),
      etym: z
        .object({
          parts: z.array(
            z
              .object({ lang: z.enum(['la', 'grc', 'ar', 'fr', 'non', 'sa']), word: Text, tr: Text.optional(), de: Text, en: Text, from: z.literal(true).optional() })
              .strict(),
          ),
          note: z.object({ de: Text, en: Text }).strict().optional(),
        })
        .strict()
        .optional(),
      subjects: z.array(z.enum(['biology', 'chemistry'])).min(1),
      chapters: z.array(z.string()).min(1),
      count: z.number().int().min(0),
    })
    .strict();
  const entries = readJson(glossaryPath) as unknown[];
  for (const raw of entries) {
    const r = GlossaryEntry.safeParse(raw);
    const id = (raw as { id?: string }).id ?? '?';
    if (!r.success) {
      err(`Glossar ${id}: ${r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`);
      continue;
    }
    const g = r.data;
    for (const rel of g.related ?? []) if (!glossary.has(rel)) err(`Glossar ${id}: verwandter Begriff ${rel} fehlt`);
    for (const text of [g.def.de, g.def.en, g.formula ?? '']) {
      checkMarkup(`Glossar ${id}`, text);
      for (const t of termIds(text)) if (!glossary.has(t)) err(`Glossar ${id}: Verweis auf unbekannten Begriff ${t}`);
    }
    if (g.molecule) {
      if (molIndex[g.molecule]?.kind !== 'molecule') err(`Glossar ${id}: Beispielmolekül ${g.molecule} fehlt in molecules/index.json`);
      else if (molIndex[g.molecule].exam) err(`Glossar ${id}: Beispielmolekül ${g.molecule} stammt aus einem Mustertest (Lösungshinweis)`);
      else if (termsInMolecules.has(id) && !(molIndex[g.molecule].groups ?? []).some((x) => x.term === id))
        warn(`Glossar ${id}: Beispielmolekül ${g.molecule} enthält die Gruppe nicht (keine Hervorhebung)`);
    }
    if (g.count === 0 && !termsInMolecules.has(id)) warn(`Glossar ${id}: wird in keiner Frage und keinem Molekül verwendet`);
  }
  for (const [mid, m] of Object.entries(molIndex)) {
    for (const t of new Set((m.groups ?? []).map((x) => x.term))) if (!glossary.has(t)) err(`Molekül ${mid}: Gruppe verweist auf unbekannten Glossarbegriff ${t}`);
    for (const part of m.parts ?? []) if (molIndex[part]?.kind !== 'molecule') err(`Schema ${mid}: Molekül ${part} fehlt`);
  }
  console.log(`Glossar: ${entries.length} Begriffe geprüft · Moleküle: ${Object.keys(molIndex).length} geprüft.`);
}

if (warnings.length) {
  console.warn(`\n${warnings.length} Hinweis(e):`);
  warnings.slice(0, 50).forEach((w) => console.warn('  · ' + w));
  if (warnings.length > 50) console.warn(`  … und ${warnings.length - 50} weitere`);
}
if (errors.length) {
  console.error(`\n✗ ${errors.length} Fehler:`);
  errors.slice(0, 100).forEach((e) => console.error('  · ' + e));
  if (errors.length > 100) console.error(`  … und ${errors.length - 100} weitere`);
  process.exit(1);
}
console.log(`\n✓ ${total} Fragen gültig`);
