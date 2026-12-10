import type { ChapterMeta, GlossaryEntry, MoleculeInfo, Question, SchemeInfo, Subject, TestManifest } from './types';

export interface SubjectManifest {
  subject: Subject;
  title: { de: string; en: string };
  chapters: ChapterMeta[];
  tests: { id: string; title: string; file: string }[];
}

export interface SubjectData {
  manifest: SubjectManifest;
  questions: Map<string, Question>;
  tests: Map<string, TestManifest>;
}

const BASE = `${import.meta.env.BASE_URL}data/`;
const cache = new Map<Subject, Promise<SubjectData>>();

async function getJSON<T>(path: string): Promise<T> {
  const res = await fetch(BASE + path, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Daten konnten nicht geladen werden: ${path} (${res.status})`);
  return res.json() as Promise<T>;
}

export function loadSubject(subject: Subject): Promise<SubjectData> {
  let p = cache.get(subject);
  if (!p) {
    p = (async () => {
      const manifest = await getJSON<SubjectManifest>(`${subject}/manifest.json`);
      const chapterFiles = await Promise.all(
        manifest.chapters.map((c) => getJSON<Question[]>(`${subject}/chapters/${c.id}.json`).catch(() => [] as Question[])),
      );
      const questions = new Map<string, Question>();
      for (const list of chapterFiles) for (const q of list) questions.set(q.id, q);
      const testList = await Promise.all(manifest.tests.map((t) => getJSON<TestManifest>(`${subject}/tests/${t.file}`)));
      const tests = new Map(testList.map((t) => [t.id, t]));
      return { manifest, questions, tests };
    })();
    p.catch(() => cache.delete(subject));
    cache.set(subject, p);
  }
  return p;
}

let glossaryPromise: Promise<Map<string, GlossaryEntry>> | null = null;

/** Glossar (public/data/glossary.json), einmal geladen und zwischengespeichert. */
export function loadGlossary(): Promise<Map<string, GlossaryEntry>> {
  if (!glossaryPromise) {
    glossaryPromise = getJSON<GlossaryEntry[]>('glossary.json').then((list) => new Map(list.map((g) => [g.id, g])));
    glossaryPromise.catch(() => (glossaryPromise = null));
  }
  return glossaryPromise;
}

let moleculesPromise: Promise<Map<string, MoleculeInfo | SchemeInfo>> | null = null;

/** Molekül-Index (public/data/molecules/index.json): Name, Stoffklasse, Summenformel, Gruppen. */
export function loadMolecules(): Promise<Map<string, MoleculeInfo | SchemeInfo>> {
  if (!moleculesPromise) {
    moleculesPromise = getJSON<Record<string, MoleculeInfo | SchemeInfo>>('molecules/index.json').then((o) => new Map(Object.entries(o)));
    moleculesPromise.catch(() => (moleculesPromise = null));
  }
  return moleculesPromise;
}

/** Kapitel eines Fachs erkennt man am Präfix: B = Biologie, C/O = Chemie. */
export function chapterSubject(chapter: string): Subject {
  return chapter.startsWith('B') ? 'biology' : 'chemistry';
}

export const SUBJECTS: Record<Subject, { de: string; short: string; icon: 'bio' | 'chem'; total: string }> = {
  biology: { de: 'Biologie', short: 'bio', icon: 'bio', total: '40 MC + 5 Kurzantworten' },
  chemistry: { de: 'Chemie', short: 'chem', icon: 'chem', total: '40 MC + 4 Kurzantworten' },
};

export function isSubject(s: string | undefined): s is Subject {
  return s === 'biology' || s === 'chemistry';
}
