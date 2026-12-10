/**
 * Prüft die Molekül-Werkzeuge (Build-Zeit): SMILES-Leser, Summenformel, Stereochemie,
 * Gruppenerkennung und die Zeichnungen (Fischer, Haworth, Halbstrukturformel).
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { analyze, hillFormula, initChem } from '../../tools/molecules/chem';
import { drawCondensed, FS, type Layout, type Node } from '../../tools/molecules/draw';
import { findGroups } from '../../tools/molecules/groups';
import { drawHaworth } from '../../tools/molecules/haworth';
import { parseSmiles } from '../../tools/molecules/smiles';

beforeAll(async () => {
  await initChem();
}, 60_000);

const label = (n: Node) => n.segs?.map((s) => s.t).join('') ?? '';
/** Knoten, der ein bestimmtes Atom enthält */
const nodeWith = (nodes: Node[], nodeOf: number[], atom: number) => nodes[nodeOf[atom]];
const terms = (smiles: string, opts = {}) => findGroups(analyze(smiles), opts).map((g) => g.term).sort();

describe('hillFormula', () => {
  it('ordnet C, H, dann alphabetisch', () => {
    expect(hillFormula(new Map([['O', 1], ['C', 2], ['H', 6]]))).toBe('C2H6O');
    expect(hillFormula(new Map([['Cl', 1], ['C', 9], ['H', 11]]))).toBe('C9H11Cl');
  });
  it('ohne Kohlenstoff alphabetisch, Ladung angehängt', () => {
    expect(hillFormula(new Map([['O', 1], ['H', 2]]))).toBe('H2O');
    expect(hillFormula(new Map([['N', 1], ['H', 4]]), 1)).toBe('H4N^+');
    expect(hillFormula(new Map([['S', 1], ['O', 4]]), -2)).toBe('O4S^2-');
  });
});

describe('parseSmiles', () => {
  it('liest Ketten, Äste und Ringschlüsse', () => {
    const p = parseSmiles('CC(C)O');
    expect(p.atoms.map((a) => a.el)).toEqual(['C', 'C', 'C', 'O']);
    expect(p.bonds).toHaveLength(3);
    expect(p.ringBonds).toHaveLength(0);
    const benzene = parseSmiles('c1ccccc1');
    expect(benzene.atoms).toHaveLength(6);
    expect(benzene.ringBonds).toHaveLength(1);
  });
  it('liest Zweibuchstaben-Elemente und explizite H', () => {
    const p = parseSmiles('ClC([H])Br');
    expect(p.atoms.map((a) => a.el)).toEqual(['Cl', 'C', 'H', 'Br']);
  });
  it('stimmt in der Atomzahl mit RDKit überein', () => {
    for (const s of ['OC(=O)[C@@]([H])(N)C', 'O[C@H]1[C@H](O)[C@@H](O)[C@H](O)[C@H](O1)CO', 'c1ccccc1[N+](=O)[O-]']) {
      expect(parseSmiles(s).atoms.length).toBe(analyze(s).atoms.length);
    }
  });
});

describe('analyze (RDKit)', () => {
  it('berechnet die Summenformel', () => {
    expect(analyze('CCO').formula).toBe('C2H6O');
    expect(analyze('C=CCc1ccccc1').formula).toBe('C9H10');
    expect(analyze('C[NH3+]').formula).toBe('CH6N^+');
  });
  it('findet Stereozentren und ihre CIP-Bezeichnung', () => {
    const ala = analyze('C[C@H](N)C(=O)O'); // L-Alanin
    expect(ala.stereo).toEqual([1]);
    expect(ala.cip).toEqual(['S']);
    expect(analyze('O=C[C@]([H])(O)[C@@]([H])(O)[C@]([H])(O)[C@]([H])(O)CO').cip.join('')).toBe('RSRR'); // D-Glucose
  });
  it('lehnt ungültige SMILES ab', () => {
    expect(() => analyze('C1CC')).toThrow();
  });
});

describe('findGroups', () => {
  it('erkennt die funktionellen Gruppen der Prüfung', () => {
    expect(terms('CC(=O)O')).toContain('carboxyl-group');
    expect(terms('CC(=O)OCC')).toContain('ester-group');
    expect(terms('CC=O')).toContain('aldehyde');
    expect(terms('CC(C)=O')).toContain('ketone');
    expect(terms('CCN')).toContain('amino-group');
    expect(terms('c1ccccc1')).toContain('benzene-ring');
    expect(terms('CC=C')).toContain('carbon-double-bond');
    expect(terms('CC(Br)C')).toContain('halogen-derivative');
    expect(terms('NCC(=O)NC(C)C(=O)O')).toContain('peptide-bond');
  });
  it('markiert jedes Atom höchstens einmal (Carboxyl statt zusätzlich OH)', () => {
    const groups = findGroups(analyze('CC(=O)O'));
    const atoms = groups.flatMap((g) => g.atoms);
    expect(new Set(atoms).size).toBe(atoms.length);
    expect(groups.map((g) => g.term)).not.toContain('hydroxyl-group');
  });
  it('markiert chirale C-Atome und lässt Gruppen auf Wunsch weg', () => {
    expect(terms('C[C@H](N)C(=O)O')).toContain('chiral-carbon');
    expect(terms('C[C@H](N)C(=O)O', { skip: ['chiral'] })).not.toContain('chiral-carbon');
  });
});

describe('Fischer-Projektion', () => {
  // D-Glucose: OH an C2 rechts, C3 links, C4 rechts, C5 rechts
  const smiles = 'O=C[C@]([H])(O)[C@@]([H])(O)[C@]([H])(O)[C@]([H])(O)CO';
  it('setzt die OH-Gruppen der D-Glucose auf die richtige Seite', () => {
    const d = drawCondensed(parseSmiles(smiles), analyze(smiles), { dir: 'v', fischer: true, collapse: ['CHO', 'CH2OH'] });
    const side = (carbon: number, oxygen: number) => {
      const c = nodeWith(d.nodes, d.ctx.nodeOf, carbon);
      const o = nodeWith(d.nodes, d.ctx.nodeOf, oxygen);
      expect(o.y).toBeCloseTo(c.y, 0);
      return o.x > c.x ? 'rechts' : 'links';
    };
    expect([side(2, 4), side(5, 7), side(8, 10), side(11, 13)]).toEqual(['rechts', 'links', 'rechts', 'rechts']);
    expect(label(d.nodes[0])).toBe('CHO');
    expect(label(d.nodes[d.nodes.length - 1])).toBe('CH2OH');
  });
  it('spiegelt L-Alanin richtig (NH2 links)', () => {
    const s = 'OC(=O)[C@@]([H])(N)C';
    const d = drawCondensed(parseSmiles(s), analyze(s), { dir: 'v', fischer: true, collapse: ['COOH'] });
    const c = nodeWith(d.nodes, d.ctx.nodeOf, 3);
    const n = nodeWith(d.nodes, d.ctx.nodeOf, 5);
    expect(n.x).toBeLessThan(c.x);
  });
});

describe('Haworth-Projektion', () => {
  const up = (smiles: string, atom: number, ringAtom: number) => {
    const h = drawHaworth(parseSmiles(smiles), analyze(smiles));
    return nodeWith(h.nodes, h.nodeOf, atom).y < nodeWith(h.nodes, h.nodeOf, ringAtom).y;
  };
  const alpha = 'O[C@@H]1[C@H](O)[C@@H](O)[C@H](O)[C@H](O1)CO';
  const beta = 'O[C@H]1[C@H](O)[C@@H](O)[C@H](O)[C@H](O1)CO';
  it('unterscheidet α (OH unten) und β (OH oben) am anomeren C', () => {
    expect(up(alpha, 0, 1)).toBe(false);
    expect(up(beta, 0, 1)).toBe(true);
  });
  it('zeichnet die D-Reihe mit CH2OH nach oben und das glucose-typische Muster', () => {
    expect(up(beta, 10, 8)).toBe(true); // CH2OH an C5
    expect(up(beta, 3, 2)).toBe(false); // OH an C2 unten
    expect(up(beta, 5, 4)).toBe(true); // OH an C3 oben
    expect(up(beta, 7, 6)).toBe(false); // OH an C4 unten
  });
  it('erkennt Ring-O, anomeres OH und die glykosidische Bindung', () => {
    const maltose = 'O[C@@H]1[C@H](O)[C@@H](O)[C@H](O[C@@H]2[C@H](O)[C@@H](O)[C@H](O)[C@H](O2)CO)[C@H](O1)CO';
    const h = drawHaworth(parseSmiles(maltose), analyze(maltose));
    const t = h.groups.map((g) => g.term);
    expect(t).toContain('glycosidic-bond');
    expect(t.filter((x) => x === 'cyclic-hemiacetal')).toHaveLength(2);
    expect(t.filter((x) => x === 'anomer')).toHaveLength(1);
    expect(h.desc).toMatch(/Brücke|glyk/i);
  });
  it('lehnt nicht unterstützte Verknüpfungen ab statt falsch zu zeichnen', () => {
    // Saccharose: (1→2)-Verknüpfung zwischen Glucose und Fructose
    const sucrose = 'OC[C@H]1O[C@@](CO)(O[C@H]2O[C@H](CO)[C@@H](O)[C@H](O)[C@H]2O)[C@@H](O)[C@@H]1O';
    expect(() => drawHaworth(parseSmiles(sucrose), analyze(sucrose))).toThrow(/Haworth/);
  });
});

describe('alle Moleküle der Datenquelle', () => {
  type Spec = { id: string; smiles?: string; style?: string; layout?: Layout; scheme?: unknown };
  const dir = join(__dirname, '../../data-src/molecules');
  const specs: Spec[] = readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Spec[])
    .filter((s) => !s.scheme);

  /** Beschriftungen dürfen sich nicht überlappen (Kasten um den Text, 1 px Toleranz) */
  const overlaps = (nodes: Node[]) => {
    const boxes = nodes
      .filter((n) => n.segs && n.w > 0)
      .map((n) => ({ n: label(n), x1: n.x - n.ax + 1, x2: n.x - n.ax + n.w - 1, y1: n.y - FS * 0.5 + 1, y2: n.y + FS * 0.5 - 1 }));
    const hits: string[] = [];
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i];
        const b = boxes[j];
        if (a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2) hits.push(`${a.n}/${b.n}`);
      }
    return hits;
  };

  it('enthält genug Moleküle', () => {
    expect(specs.length).toBeGreaterThan(90);
  });
  it('zeichnet jedes Molekül ohne überlappende Beschriftungen', () => {
    const bad: string[] = [];
    for (const s of specs) {
      const p = parseSmiles(s.smiles!);
      const chem = analyze(s.smiles!);
      const nodes = s.style === 'haworth' ? drawHaworth(p, chem).nodes : drawCondensed(p, chem, s.layout ?? {}).nodes;
      const hits = overlaps(nodes);
      if (hits.length) bad.push(`${s.id}: ${hits.join(', ')}`);
    }
    expect(bad).toEqual([]);
  });
});
