export type Subject = 'biology' | 'chemistry';
export type Part = 'A' | 'B';
export type OptionId = 'A' | 'B' | 'C' | 'D';
export type QuestionType = 'mc' | 'mc-combination' | 'short';
export type Lang = 'de' | 'en';

export interface Option {
  id: OptionId;
  text: string;
}

export interface ShortField {
  /** Beschriftung des Eingabefelds (EN, wie in der Prüfung) */
  label?: string;
  /** Vollständige, akzeptierte Antworten (Synonyme). Ein Treffer = voll richtig. */
  accept?: string[];
  /** Schlüsselwort-Gruppen für Aufzählungen: jede Gruppe = Synonyme; Anteil getroffener Gruppen = Punktanteil. */
  keywords?: string[][];
}

export interface ShortSpec {
  /** auto = automatische Prüfung; self = Musterlösung + Selbstbewertung */
  mode: 'auto' | 'self';
  fields: ShortField[];
  /** Musterlösung (EN, mit Markup) */
  sample: string;
}

export interface Explanation {
  why: string;
  wrong?: Partial<Record<OptionId, string>>;
}

export interface Origin {
  test: number;
  number: string; // "A10" | "B3"
  variantGroup?: string;
  keyNote?: { de: string; en: string };
  ambiguous?: boolean;
}

export interface Question {
  id: string;
  subject: Subject;
  part: Part;
  type: QuestionType;
  chapter: string;
  syllabusTopic: string;
  difficulty: 1 | 2 | 3;
  source: 'original' | 'generated';
  origin?: Origin;
  stem: string;
  statements?: { label: string; text: string }[];
  options?: Option[];
  answer?: OptionId;
  shuffle?: boolean;
  media?: { molecule?: string; scheme?: string };
  short?: ShortSpec;
  explanation: Record<Lang, Explanation>;
  glossary: string[];
}

export interface ChapterMeta {
  id: string;
  subject: Subject;
  title: { de: string; en: string };
  syllabusTopics: string[];
  section?: 'general' | 'organic';
}

export interface TestManifest {
  id: string;
  subject: Subject;
  title: string;
  parts: Record<Part, string[]>;
}

/** Ergebnis einer beantworteten Frage: 1 = richtig, 0.5 = teilweise, 0 = falsch */
export type Score = 0 | 0.5 | 1;

export interface AnswerRecord {
  qid: string;
  choice?: OptionId;
  text?: string[];
  score: Score;
  /** true, wenn die Bewertung durch Selbsteinschätzung zustande kam */
  self?: boolean;
  /** Kurzantwort geprüft, Selbstbewertung steht noch aus */
  pending?: boolean;
  /** Ergebnis der automatischen Prüfung (vor evtl. Korrektur durch Selbstbewertung) */
  auto?: Score;
}

/** Eintrag im Glossar (public/data/glossary.json) */
export interface GlossaryEntry {
  id: string;
  /** Fachbegriff wie in der Prüfung (Englisch) */
  en: string;
  de: string;
  /** 2–4 Sätze; Markup wie in Fragen erlaubt ($Formel$, [[begriff]]) */
  def: Record<Lang, string>;
  /** optionale Formel/Gleichung als Markup */
  formula?: string;
  /** Beispielmolekül (ID in data/molecules) als Skizze, die passende Gruppe wird hervorgehoben */
  molecule?: string;
  related?: string[];
  /** Wortherkunft (aus data-src/etymology.json) */
  etym?: Etymology;
  /** aus der Verwendung in den Fragen abgeleitet */
  subjects: Subject[];
  /** Kapitel, in denen der Begriff vorkommt (Syllabus-Reihenfolge) */
  chapters: string[];
  /** Anzahl der Fragen, in denen der Begriff markiert ist */
  count: number;
}

/** Antippbare Gruppe eines Moleküls (aus public/data/molecules/index.json) */
export interface MoleculeGroupInfo {
  type: string;
  /** Glossarbegriff */
  term: string;
  de: string;
  en: string;
  count: number;
}

export interface MoleculeInfo {
  kind: 'molecule';
  name: Record<Lang, string>;
  class: Record<Lang, string>;
  chapter: string;
  /** Summenformel (Hill), Ladung als ^+ / ^- */
  formula: string;
  smiles: string;
  stereocentres: number;
  groups: MoleculeGroupInfo[];
  /** neutrale Strukturbeschreibung ohne Namen (Screenreader) */
  desc: string;
  /** stammt aus einem Mustertest */
  exam?: boolean;
}

export interface SchemeInfo {
  kind: 'scheme';
  parts: string[];
  desc: string;
}

/** Sprachen der Wortherkunft: Latein, Altgriechisch, Arabisch, Französisch, Altnordisch, Sanskrit */
export type EtymLang = 'la' | 'grc' | 'ar' | 'fr' | 'non' | 'sa';

/** Ein Wortbestandteil, z. B. griech. ὠσμός ōsmós ‚Stoß‘ */
export interface EtymPart {
  lang: EtymLang;
  word: string;
  /** Umschrift bei nicht lateinischer Schrift */
  tr?: string;
  de: string;
  en: string;
  /** true: „von …“ (Ableitung des vorigen Teils), sonst „+“ (Zusammensetzung) */
  from?: boolean;
}

export interface Etymology {
  parts: EtymPart[];
  /** Hinweis, z. B. Namensgeber oder Endungen wie -ase */
  note?: Record<Lang, string>;
}
