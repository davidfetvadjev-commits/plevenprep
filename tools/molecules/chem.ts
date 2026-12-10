/**
 * Chemie-Prüfung mit RDKit.js (nur zur Build-Zeit, im Browser läuft kein RDKit).
 * Liefert für ein SMILES: Atome mit H-Zahl und Ladung, Kekulé-Bindungsordnungen,
 * Summenformel (Hill-Schreibweise), Stereozentren und Treffer für SMARTS-Muster.
 */
import { createRequire } from 'node:module';

export interface CAtom {
  z: number;
  el: string;
  h: number;
  charge: number;
}
export interface CBond {
  a: number;
  b: number;
  order: number;
}
export interface Chem {
  atoms: CAtom[];
  bonds: CBond[];
  formula: string;
  /** Atomindizes der Stereozentren (auch ohne Angabe von @/@@) */
  stereo: number[];
  /** CIP-Bezeichnung je Stereozentrum (R, S oder ? ohne Angabe), gleiche Reihenfolge wie stereo */
  cip: string[];
  match(smarts: string): number[][];
  canonical: string;
}

const SYMBOL: Record<number, string> = { 1: 'H', 5: 'B', 6: 'C', 7: 'N', 8: 'O', 9: 'F', 11: 'Na', 12: 'Mg', 15: 'P', 16: 'S', 17: 'Cl', 19: 'K', 20: 'Ca', 35: 'Br', 53: 'I' };

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RDKitModule = any;
let rdkit: RDKitModule | null = null;

export async function initChem(): Promise<void> {
  if (rdkit) return;
  const require = createRequire(import.meta.url);
  const init = require('@rdkit/rdkit');
  rdkit = await init();
}

/** Summenformel nach Hill: C, H, dann alphabetisch; ohne C alles alphabetisch. Ladung angehängt. */
export function hillFormula(counts: Map<string, number>, charge = 0): string {
  const els = [...counts.keys()];
  const order = counts.has('C') ? ['C', 'H', ...els.filter((e) => e !== 'C' && e !== 'H').sort()] : els.sort();
  let f = order
    .filter((e) => counts.get(e))
    .map((e) => e + (counts.get(e)! > 1 ? counts.get(e) : ''))
    .join('');
  if (charge) f += `^${Math.abs(charge) > 1 ? Math.abs(charge) : ''}${charge > 0 ? '+' : '-'}`;
  return f;
}

export function analyze(smiles: string): Chem {
  if (!rdkit) throw new Error('initChem() zuerst aufrufen');
  // Das Molekül bleibt bis zum Ende des Build-Laufs bestehen (für match); bei wenigen Dutzend Molekülen unkritisch.
  const mol = rdkit.get_mol(smiles, JSON.stringify({ removeHs: false }));
  if (!mol) throw new Error(`RDKit kann das SMILES nicht lesen: ${smiles}`);
  const json = JSON.parse(mol.get_json());
  const defAtom = json.defaults.atom;
  const defBond = json.defaults.bond;
  const m = json.molecules[0];
  const atoms: CAtom[] = m.atoms.map((a: Record<string, number>) => {
    const z = a.z ?? defAtom.z;
    const el = SYMBOL[z];
    if (!el) throw new Error(`Element mit Ordnungszahl ${z} fehlt in der Symboltabelle`);
    return { z, el, h: a.impHs ?? defAtom.impHs, charge: a.chg ?? defAtom.chg };
  });
  const bonds: CBond[] = (m.bonds ?? []).map((b: { atoms: [number, number]; bo?: number }) => ({ a: b.atoms[0], b: b.atoms[1], order: b.bo ?? defBond.bo }));
  const counts = new Map<string, number>();
  let charge = 0;
  for (const a of atoms) {
    counts.set(a.el, (counts.get(a.el) ?? 0) + 1);
    if (a.h) counts.set('H', (counts.get('H') ?? 0) + a.h);
    charge += a.charge;
  }
  const tags = JSON.parse(mol.get_stereo_tags()) as { CIP_atoms: [number, string][] };
  const match = (smarts: string): number[][] => {
    const q = rdkit.get_qmol(smarts);
    if (!q) throw new Error(`SMARTS nicht lesbar: ${smarts}`);
    try {
      const res = JSON.parse(mol.get_substruct_matches(q));
      const list = Array.isArray(res) ? res : res && res.atoms ? [res] : [];
      return list.map((r: { atoms: number[] }) => r.atoms);
    } finally {
      q.delete();
    }
  };
  // kanonisches SMILES ohne explizite H (zum Vergleich mit Referenzformeln)
  const plain = rdkit.get_mol(smiles);
  const canonical = plain.get_smiles();
  plain.delete();
  return { atoms, bonds, formula: hillFormula(counts, charge), stereo: tags.CIP_atoms.map(([i]) => i), cip: tags.CIP_atoms.map(([, c]) => c.replace(/[()]/g, '')), match, canonical };
}
