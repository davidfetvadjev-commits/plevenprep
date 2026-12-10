/**
 * Funktionelle Gruppen: Erkennung per SMARTS (RDKit) und antippbare Bereiche im SVG.
 * Reihenfolge = Vorrang: Atome einer Gruppe weiter oben werden nicht noch einmal vergeben
 * (die OH-Gruppe einer Carboxylgruppe ist keine eigene Hydroxylgruppe).
 */
import type { Chem } from './chem';
import type { Node } from './draw';

export interface GroupType {
  type: string;
  smarts?: string;
  /** welche Atome des Musters zur Gruppe gehören (Standard: alle) */
  keep?: number[];
  term: string;
  de: string;
  en: string;
}

export const GROUP_TYPES: GroupType[] = [
  { type: 'carboxyl', smarts: '[CX3](=O)[OX2H1]', term: 'carboxyl-group', de: 'Carboxylgruppe', en: 'carboxyl group' },
  { type: 'carboxylate', smarts: '[CX3](=O)[OX1-]', term: 'carboxyl-group', de: 'Carboxylatgruppe', en: 'carboxylate group' },
  { type: 'ester', smarts: '[#6][CX3](=O)[OX2H0][#6]', keep: [1, 2, 3], term: 'ester-group', de: 'Estergruppe', en: 'ester group' },
  { type: 'peptide', smarts: '[CX4][CX3](=O)[NX3H1][CX4]', keep: [1, 2, 3], term: 'peptide-bond', de: 'Peptidbindung', en: 'peptide bond' },
  { type: 'amide', smarts: '[CX3](=O)[NX3]', term: 'amide-group', de: 'Amidgruppe', en: 'amide group' },
  { type: 'aldehyde', smarts: '[CX3H1](=O)[#6]', keep: [0, 1], term: 'aldehyde', de: 'Aldehydgruppe', en: 'aldehyde group' },
  { type: 'aldehyde', smarts: '[CX3H2]=O', term: 'aldehyde', de: 'Aldehydgruppe', en: 'aldehyde group' },
  { type: 'ketone', smarts: '[#6][CX3](=O)[#6]', keep: [1, 2], term: 'ketone', de: 'Carbonylgruppe (Keton)', en: 'carbonyl group (ketone)' },
  { type: 'nitro', smarts: '[N+](=O)[O-]', term: 'nitro-group', de: 'Nitrogruppe', en: 'nitro group' },
  { type: 'hydroxyl', smarts: '[OX2H1][#6]', keep: [0], term: 'hydroxyl-group', de: 'Hydroxylgruppe', en: 'hydroxyl group' },
  { type: 'amino', smarts: '[NX3;!$(N=*);!$(N#*);!$(N[#6]=[O,N]);!$(N~[O,N])]', term: 'amino-group', de: 'Aminogruppe', en: 'amino group' },
  { type: 'amino', smarts: '[NX4+;!H0]', term: 'amino-group', de: 'Ammoniumgruppe (protonierte Aminogruppe)', en: 'ammonium group (protonated amino group)' },
  { type: 'ether', smarts: '[OX2H0]([#6])[#6]', keep: [0], term: 'ether-group', de: 'Ether-Sauerstoff (C–O–C)', en: 'ether oxygen (C–O–C)' },
  { type: 'halogen', smarts: '[F,Cl,Br,I;X1][#6]', keep: [0], term: 'halogen-derivative', de: 'Halogenatom', en: 'halogen atom' },
  { type: 'benzene', smarts: 'c1ccccc1', term: 'benzene-ring', de: 'Benzolring', en: 'benzene ring' },
  { type: 'alkene', smarts: '[CX3]=[CX3]', term: 'carbon-double-bond', de: 'C=C-Doppelbindung', en: 'C=C double bond' },
  { type: 'alkyne', smarts: '[CX2]#[CX2]', term: 'triple-bond', de: 'C≡C-Dreifachbindung', en: 'C≡C triple bond' },
];

export const CHIRAL: GroupType = { type: 'chiral', term: 'chiral-carbon', de: 'chirales C-Atom (Stereozentrum)', en: 'chiral carbon (stereocentre)' };

export interface FoundGroup {
  type: string;
  atoms: number[];
  term: string;
  de: string;
  en: string;
  /** zusätzliche Markierungslinien (fertige Zeichenkoordinaten), z. B. für die geknickte O-Brücke */
  hl?: [number, number][][];
}

export interface GroupOptions {
  /** zusätzliche, von Hand festgelegte Gruppen (z. B. Methyl-Seitenkette) */
  add?: FoundGroup[];
  /** Gruppentypen, die nicht markiert werden sollen */
  skip?: string[];
}

export function findGroups(chem: Chem, opts: GroupOptions = {}): FoundGroup[] {
  const out: FoundGroup[] = [];
  const claimed = new Set<number>();
  for (const g of opts.add ?? []) {
    out.push(g);
    g.atoms.forEach((a) => claimed.add(a));
  }
  for (const t of GROUP_TYPES) {
    if (opts.skip?.includes(t.type)) continue;
    for (const m of chem.match(t.smarts!)) {
      const atoms = t.keep ? t.keep.map((k) => m[k]) : m;
      if (atoms.some((a) => claimed.has(a))) continue;
      atoms.forEach((a) => claimed.add(a));
      out.push({ type: t.type, atoms, term: t.term, de: t.de, en: t.en });
    }
  }
  if (!opts.skip?.includes('chiral'))
    for (const a of chem.stereo) {
      if (chem.atoms[a].el !== 'C' || claimed.has(a)) continue;
      out.push({ type: CHIRAL.type, atoms: [a], term: CHIRAL.term, de: CHIRAL.de, en: CHIRAL.en });
    }
  return out;
}

const f = (n: number) => +n.toFixed(1);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

/**
 * Antippbare Bereiche für die gefundenen Gruppen: abgerundete Kästen um die Beschriftungen,
 * breite Striche entlang der Bindungen innerhalb der Gruppe, gefüllter Ring beim Benzolring.
 * Darüber ein unsichtbarer, etwas größerer Bereich als Tippfläche.
 */
export function groupsSvg(groups: FoundGroup[], nodes: Node[], nodeOf: number[], edges: [number, number][], prefix = ''): string {
  return groups
    .map((g, gi) => {
      const ns = [...new Set(g.atoms.map((a) => nodeOf[a]))].map((i) => nodes[i]);
      const inG = new Set(ns.map((n) => n.id));
      let shapes = '';
      const xs: number[] = [];
      const ys: number[] = [];
      if (g.type === 'benzene' && ns.every((n) => !n.segs)) {
        const cx = ns.reduce((s, n) => s + n.x, 0) / ns.length;
        const cy = ns.reduce((s, n) => s + n.y, 0) / ns.length;
        // Ecken in Umlaufreihenfolge
        const ring = [...ns].sort((a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx));
        shapes += `<polygon points="${ring.map((n) => `${f(n.x)},${f(n.y)}`).join(' ')}" stroke-width="10" stroke-linejoin="round"/>`;
        ring.forEach((n) => (xs.push(n.x), ys.push(n.y)));
      } else {
        for (const n of ns) {
          if (n.segs) {
            const x0 = n.x - n.ax - 3;
            const y0 = n.y - 10;
            const w = n.w + 6;
            const h = 20 + (n.segs.some((s) => s.k === 'sub') ? 2 : 0);
            shapes += `<rect x="${f(x0)}" y="${f(y0)}" width="${f(w)}" height="${f(h)}" rx="6"/>`;
            xs.push(x0, x0 + w);
            ys.push(y0, y0 + h);
          } else {
            shapes += `<circle cx="${f(n.x)}" cy="${f(n.y)}" r="7"/>`;
            xs.push(n.x - 7, n.x + 7);
            ys.push(n.y - 7, n.y + 7);
          }
        }
        for (const [a, b] of edges) {
          if (!inG.has(a) || !inG.has(b)) continue;
          shapes += `<line x1="${f(nodes[a].x)}" y1="${f(nodes[a].y)}" x2="${f(nodes[b].x)}" y2="${f(nodes[b].y)}" stroke-width="10" stroke-linecap="round"/>`;
        }
      }
      for (const line of g.hl ?? []) {
        shapes += `<polyline points="${line.map(([x, y]) => `${f(x)},${f(y)}`).join(' ')}" fill="none" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/>`;
        line.forEach(([x, y]) => (xs.push(x), ys.push(y)));
      }
      // Tippfläche: mindestens 28 × 28 px um die Gruppe
      const x0 = Math.min(...xs);
      const x1 = Math.max(...xs);
      const y0 = Math.min(...ys);
      const y1 = Math.max(...ys);
      const padX = Math.max(4, (28 - (x1 - x0)) / 2);
      const padY = Math.max(4, (28 - (y1 - y0)) / 2);
      const hit = `<rect class="fg-hit" x="${f(x0 - padX)}" y="${f(y0 - padY)}" width="${f(x1 - x0 + 2 * padX)}" height="${f(y1 - y0 + 2 * padY)}" fill="transparent" stroke="none"/>`;
      return `<g class="fg" data-fg="${g.type}" data-term="${esc(g.term)}" data-fg-id="${prefix}${gi}" tabindex="0" role="button" aria-label="${esc(g.de)} – im Glossar öffnen">${hit}<g class="fg-hl">${shapes}</g></g>`;
    })
    .join('');
}
