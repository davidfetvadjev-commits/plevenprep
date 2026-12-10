/**
 * Minimaler SMILES-Leser für die Darstellung.
 *
 * Die Chemie (H-Zahlen, Ladungen, Kekulé-Bindungsordnungen, Gruppen) liefert RDKit. Dieser Leser
 * hält nur fest, was RDKit nicht verrät: wie die Formel geschrieben wurde. Daraus folgt das Layout:
 *   - die Atome auf oberster Ebene bilden die Hauptkette,
 *   - Klammern sind Seitenäste,
 *   - Ringschluss-Ziffern bilden Ringe,
 *   - die Nachbarreihenfolge jedes Atoms (für @/@@ beim Prüfen von Haworth/Fischer).
 * Die Atomnummern stimmen mit RDKit überein (RDKit behält die Eingabereihenfolge bei).
 */

export interface SAtom {
  i: number;
  el: string; // Elementsymbol, groß geschrieben (c → C)
  aromatic: boolean;
  bracket: boolean;
  /** @ oder @@ (nur Tetraeder-Stereo) */
  chiral?: '@' | '@@';
  /** H in eckigen Klammern ([C@@H]) – zählt bei der Nachbarreihenfolge mit */
  bracketH: number;
  parent: number | null;
  /** Fortsetzung auf derselben Klammerebene */
  main: number | null;
  /** Seitenäste in Schreibreihenfolge */
  branches: number[];
  /** Nachbarn in SMILES-Reihenfolge; 'H' = Klammer-H */
  order: (number | 'H')[];
}

export interface SBond {
  a: number;
  b: number;
  /** Bindungszeichen aus dem SMILES ('' = implizit) */
  sym: string;
  ring: boolean;
}

export interface Parsed {
  atoms: SAtom[];
  bonds: SBond[];
  /** Ringschluss-Bindungen (Indizes in bonds) */
  ringBonds: number[];
}

const ORGANIC = ['Cl', 'Br', 'B', 'C', 'N', 'O', 'P', 'S', 'F', 'I', 'b', 'c', 'n', 'o', 'p', 's'];

export function parseSmiles(smi: string): Parsed {
  const atoms: SAtom[] = [];
  const bonds: SBond[] = [];
  const ringBonds: number[] = [];
  const stack: number[] = [];
  const open = new Map<string, { atom: number; sym: string; slot: number }>();
  let prev: number | null = null;
  let pendingBond = '';
  let branchStart = false;
  let i = 0;

  const addAtom = (el: string, aromatic: boolean, bracket: boolean, chiral: SAtom['chiral'], bracketH: number) => {
    const idx = atoms.length;
    const a: SAtom = { i: idx, el, aromatic, bracket, chiral, bracketH, parent: prev, main: null, branches: [], order: [] };
    atoms.push(a);
    if (prev !== null) {
      const p = atoms[prev];
      if (branchStart) p.branches.push(idx);
      else p.main = idx;
      p.order.push(idx);
      a.order.push(prev);
      bonds.push({ a: prev, b: idx, sym: pendingBond, ring: false });
    }
    if (bracketH > 0) a.order.push('H');
    pendingBond = '';
    branchStart = false;
    prev = idx;
  };

  while (i < smi.length) {
    const ch = smi[i];
    if (ch === '(') {
      if (prev === null) throw new Error(`SMILES: Klammer ohne Atom bei ${i}`);
      stack.push(prev);
      branchStart = true;
      i++;
    } else if (ch === ')') {
      const p = stack.pop();
      if (p === undefined) throw new Error(`SMILES: ")" ohne "(" bei ${i}`);
      prev = p;
      branchStart = false;
      i++;
    } else if ('-=#:/\\'.includes(ch)) {
      pendingBond = ch === '/' || ch === '\\' ? '-' : ch;
      i++;
    } else if (ch === '.') {
      throw new Error('SMILES: getrennte Teile (".") werden nicht unterstützt – bitte als Schema anlegen');
    } else if (/\d/.test(ch) || ch === '%') {
      const key = ch === '%' ? smi.slice(i + 1, i + 3) : ch;
      i += ch === '%' ? 3 : 1;
      if (prev === null) throw new Error('SMILES: Ringziffer ohne Atom');
      const o = open.get(key);
      if (o) {
        open.delete(key);
        const sym = pendingBond || o.sym;
        bonds.push({ a: o.atom, b: prev, sym, ring: true });
        ringBonds.push(bonds.length - 1);
        // Nachbarreihenfolge: beim öffnenden Atom an der Stelle der Ziffer, hier jetzt
        atoms[o.atom].order[o.slot] = prev;
        atoms[prev].order.push(o.atom);
      } else {
        const slot = atoms[prev].order.length;
        atoms[prev].order.push(-1); // Platzhalter bis zum Ringschluss
        open.set(key, { atom: prev, sym: pendingBond, slot });
      }
      pendingBond = '';
    } else if (ch === '[') {
      const end = smi.indexOf(']', i);
      if (end < 0) throw new Error('SMILES: "]" fehlt');
      const body = smi.slice(i + 1, end);
      const m = /^(\d+)?([A-Z][a-z]?|[a-z][a-z]?)(@@|@)?(H\d?)?([+-]+\d*)?(?::\d+)?$/.exec(body);
      if (!m) throw new Error(`SMILES: Klammeratom [${body}] nicht verstanden`);
      const sym = m[2];
      const aromatic = sym[0] === sym[0].toLowerCase();
      const el = aromatic ? sym[0].toUpperCase() + sym.slice(1) : sym;
      const h = m[4] ? (m[4].length > 1 ? Number(m[4].slice(1)) : 1) : 0;
      addAtom(el, aromatic, true, m[3] as SAtom['chiral'], h);
      i = end + 1;
    } else {
      const sym = ORGANIC.find((s) => smi.startsWith(s, i));
      if (!sym) throw new Error(`SMILES: Zeichen "${ch}" bei ${i} nicht verstanden`);
      const aromatic = sym === sym.toLowerCase();
      addAtom(aromatic ? sym.toUpperCase() : sym, aromatic, false, undefined, 0);
      i += sym.length;
    }
  }
  if (stack.length) throw new Error('SMILES: Klammer nicht geschlossen');
  if (open.size) throw new Error('SMILES: Ring nicht geschlossen');
  return { atoms, bonds, ringBonds };
}

type V3 = [number, number, number];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * Welche Chiralitätsangabe (@/@@) passt zu einer räumlichen Anordnung?
 * pos liefert die Koordinate jedes Nachbarn (rechtshändiges System) relativ zum Zentrum.
 * '@' bedeutet: vom ersten Nachbarn aus gesehen laufen die übrigen drei gegen den Uhrzeigersinn.
 */
export function chiralityFromCoords(order: (number | 'H')[], pos: (n: number | 'H') => V3): '@' | '@@' {
  if (order.length !== 4) throw new Error(`Stereozentrum braucht 4 Nachbarn, hat ${order.length}`);
  const [v0, v1, v2, v3] = order.map(pos);
  // Normale der Ebene v1→v2→v3 zeigt bei Gegen-Uhrzeigersinn (rechte Hand) zum Betrachter bei v0
  const n = cross(sub(v2, v1), sub(v3, v1));
  return dot(n, sub(v0, v1)) > 0 ? '@' : '@@';
}
