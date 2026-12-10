import { blueprintFor, drawExam, drawRandom, filterSource, mulberry32, shuffle, type Distribution, type SourceFilter } from './blueprint';
import type { SubjectData } from './data';
import type { Session, SessionItem } from './session';
import type { Part, Question } from './types';

export type Mode = Session['mode'];

export interface BuildOptions {
  source: SourceFilter;
  distribution?: Distribution;
  /** Anzahl Fragen (mc, short, chapter) */
  count?: number;
  /** Kapitel (chapter) */
  chapters?: string[];
  /** welche Teile (chapter): A = MC, B = Kurzantworten */
  parts?: Part[];
  /** Fragen-IDs (errors) */
  ids?: string[];
  seed?: number;
}

export interface Built {
  title: string;
  items: SessionItem[];
  /** Hinweis, falls weniger Fragen als gewünscht verfügbar waren */
  note?: string;
}

const toItems = (qs: Question[]): SessionItem[] => qs.map((q) => ({ qid: q.id, part: q.part }));

/** MC zuerst, dann Kurzantworten – so bleibt der Zähler „A n/x“ → „B n/y“ wie im Test. */
const byPart = (qs: Question[]) => [...qs.filter((q) => q.part === 'A'), ...qs.filter((q) => q.part === 'B')];

export function buildSession(mode: Exclude<Mode, 'test' | 'retry'>, data: SubjectData, o: BuildOptions): Built {
  const rnd = mulberry32(o.seed ?? Math.floor(Math.random() * 2 ** 31));
  const pool = filterSource(data.questions.values(), o.source);
  const order = new Map(data.manifest.chapters.map((c, i) => [c.id, i]));

  switch (mode) {
    case 'exam': {
      const bp = blueprintFor(data.manifest.subject, o.distribution ?? 'sample');
      const d = drawExam(bp, pool, data.manifest.chapters, rnd);
      const missing = d.missing.A + d.missing.B;
      return {
        title: 'Prüfungssimulation',
        items: toItems([...d.A, ...d.B]),
        note: missing
          ? `Mit dem gewählten Filter gibt es nicht genug Fragen: ${d.A.length} statt ${d.A.length + d.missing.A} MC, ${d.B.length} statt ${d.B.length + d.missing.B} Kurzantworten.`
          : undefined,
      };
    }
    case 'mc':
    case 'short': {
      const part: Part = mode === 'mc' ? 'A' : 'B';
      const want = o.count ?? (part === 'A' ? 20 : 5);
      const qs = drawRandom(pool.filter((q) => q.part === part), want, rnd);
      return {
        title: mode === 'mc' ? 'Nur Multiple Choice' : 'Nur Kurzantworten',
        items: toItems(qs),
        note: qs.length < want ? `Nur ${qs.length} passende Fragen verfügbar.` : undefined,
      };
    }
    case 'chapter': {
      const chapters = new Set(o.chapters ?? []);
      const parts = new Set(o.parts ?? ['A', 'B']);
      const candidates = pool.filter((q) => chapters.has(q.chapter) && parts.has(q.part));
      const want = o.count ?? candidates.length;
      const qs = drawRandom(candidates, want, rnd);
      // innerhalb eines Teils nach Kapitel gruppiert, im Kapitel zufällig
      const sorted = qs.slice().sort((a, b) => a.part.localeCompare(b.part) || (order.get(a.chapter) ?? 0) - (order.get(b.chapter) ?? 0));
      const ids = [...chapters].sort((a, b) => (order.get(a) ?? 0) - (order.get(b) ?? 0));
      return {
        title: ids.length === 1 ? `Kapitel ${ids[0]} · ${data.manifest.chapters.find((c) => c.id === ids[0])?.title.de ?? ''}` : `${ids.length} Kapitel`,
        items: toItems(sorted),
        note: qs.length < want ? `Nur ${qs.length} passende Fragen verfügbar.` : undefined,
      };
    }
    case 'errors': {
      const qs = (o.ids ?? []).map((id) => data.questions.get(id)).filter((q): q is Question => !!q);
      return { title: 'Fehlerkiste', items: toItems(byPart(shuffle(qs, rnd))) };
    }
    default:
      return { title: '', items: [] };
  }
}
