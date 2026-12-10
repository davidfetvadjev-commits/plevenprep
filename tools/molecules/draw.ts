/**
 * Zeichnet Moleküle als Halbstrukturformel im Stil der Prüfung:
 *   CH3 – CH – CH2 – …   Hauptkette waagrecht (oder senkrecht wie eine Fischer-Projektion),
 *         |              Seitenäste senkrecht dazu, Ringe als Vieleck (Benzol mit Doppelbindungen).
 *         OH
 * Die Reihenfolge im SMILES bestimmt das Layout: Hauptkette = Atome ohne Klammer, Klammern = Äste.
 * Zwischen mehreren möglichen Seiten für die Äste wird die Variante ohne Überschneidungen gewählt.
 */
import type { Chem } from './chem';
import { chiralityFromCoords, type Parsed } from './smiles';

// ── Schrift (Inter 500, gemessene Laufweiten in em) ───────────────────────────
const W: Record<string, number> = {
  '0': 0.65, '1': 0.42, '2': 0.62, '3': 0.63, '4': 0.66, '5': 0.6, '6': 0.63, '7': 0.57, '8': 0.63, '9': 0.63,
  C: 0.73, H: 0.74, O: 0.77, N: 0.76, S: 0.65, P: 0.64, F: 0.59, I: 0.27, B: 0.66, K: 0.69, M: 0.91,
  r: 0.39, l: 0.25, a: 0.57, g: 0.62, '+': 0.67, '−': 0.67, '-': 0.46, '=': 0.67, '(': 0.37, ')': 0.37, ' ': 0.27,
};
export const FS = 15;
const SUB = 0.72;
const GAP = 2.5; // Abstand Bindungsstrich ↔ Beschriftung
const BOND = 17; // waagrecht: Abstand zwischen zwei Beschriftungen
const ROW = 34; // senkrecht: Abstand der Ankerpunkte
const HALF = 7; // halbe Höhe einer Beschriftung (für Layout)
const CLIP_H = 6; // halbe Höhe für das Kürzen senkrechter Striche
const RING_R = 22; // Radius Benzolring (= Bindungslänge im Sechseck)
const RING_SUB = 13; // sichtbare Länge der Bindung Ring → Substituent

export type Seg = { t: string; k: 'n' | 'sub' | 'sup' };
export const segWidth = (s: Seg) => [...s.t].reduce((w, c) => w + (W[c] ?? 0.6), 0) * FS * (s.k === 'n' ? 1 : SUB);
export const segsWidth = (segs: Seg[]) => segs.reduce((w, s) => w + segWidth(s), 0);

type P = [number, number];
const f = (n: number) => +n.toFixed(1);

export interface Node {
  id: number;
  atoms: number[];
  anchor: number;
  segs: Seg[] | null; // null = unbeschriftete Ringecke
  /** Abstand Textanfang → Mitte des Elementsymbols */
  ax: number;
  w: number;
  x: number;
  y: number;
  ring: number | null;
  parent: number | null;
  main: number | null;
  branches: number[];
}

export interface GroupDef {
  type: string;
  atoms: number[];
  term: string;
  de: string;
  en: string;
}

export type CollapseKind = 'COOH' | 'CHO' | 'CH2OH' | 'CO' | 'COO' | 'CONH2' | 'CN';

export interface Layout {
  dir?: 'h' | 'v';
  /** erstes Atom eines Astes → Seite */
  sides?: Record<string, 'up' | 'down' | 'left' | 'right'>;
  /**
   * CHO, COOH, CO, COO, CH2OH, CONH2, CN als zusammengefasster Text: true = alle, Liste = nur diese.
   * NO2 wird immer zusammengefasst (Prüfungsschreibweise –NO2).
   */
  collapse?: boolean | CollapseKind[];
  /** senkrechte Kette mit expliziten H: Seiten so wählen, dass die Stereo-Angaben stimmen */
  fischer?: boolean;
}

export interface Drawing {
  width: number;
  height: number;
  /** SVG-Inhalt ohne äußeres <svg> */
  body: string;
  nodes: Node[];
}

// ── Beschriftungen ───────────────────────────────────────────────────────────

function hSegs(h: number): Seg[] {
  if (!h) return [];
  return h > 1 ? [{ t: 'H', k: 'n' }, { t: String(h), k: 'sub' }] : [{ t: 'H', k: 'n' }];
}
function chargeSeg(c: number): Seg[] {
  if (!c) return [];
  return [{ t: (Math.abs(c) > 1 ? String(Math.abs(c)) : '') + (c > 0 ? '+' : '−'), k: 'sup' }];
}

/** Beschriftung eines Atoms; H links (HO–, H2N–) oder rechts (CH3, OH). */
function atomLabel(el: string, h: number, charge: number, hLeft: boolean): { segs: Seg[]; ax: number } {
  const sym: Seg = { t: el, k: 'n' };
  const hs = hSegs(h);
  if (hLeft && hs.length) {
    const segs = [...hs, sym, ...chargeSeg(charge)];
    return { segs, ax: segsWidth(hs) + segWidth(sym) / 2 };
  }
  return { segs: [sym, ...hs, ...chargeSeg(charge)], ax: segWidth(sym) / 2 };
}

/** Text aus einer Formel-Zeichenkette wie "COOH", "CH2OH", "HOCH2" (Ziffern nach Buchstaben tief). */
function textSegs(s: string): Seg[] {
  const out: Seg[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const k: Seg['k'] = /\d/.test(c) && i > 0 && /[A-Za-z\d]/.test(s[i - 1]) ? 'sub' : c === '+' || c === '−' ? 'sup' : 'n';
    if (out.length && out[out.length - 1].k === k) out[out.length - 1].t += c;
    else out.push({ t: c, k });
  }
  return out;
}

// ── Darstellungsbaum ─────────────────────────────────────────────────────────

interface Ctx {
  p: Parsed;
  chem: Chem;
  layout: Layout;
  nodes: Node[];
  nodeOf: number[];
  rings: number[][];
  ringOf: (number | null)[];
  bondOrder: Map<string, number>;
}

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

function childrenOf(p: Parsed, i: number): number[] {
  const a = p.atoms[i];
  return [...a.branches, ...(a.main !== null ? [a.main] : [])];
}

/** Ringe aus den Ringschluss-Bindungen: Pfad im SMILES-Baum vom öffnenden zum schließenden Atom. */
function findRings(p: Parsed): number[][] {
  return p.ringBonds.map((bi) => {
    const { a, b } = p.bonds[bi];
    const path: number[] = [];
    let cur: number | null = b;
    while (cur !== null && cur !== a) {
      path.push(cur);
      cur = p.atoms[cur].parent;
    }
    if (cur !== a) throw new Error('Ring nicht als Pfad im SMILES-Baum gefunden');
    path.push(a);
    return path.reverse();
  });
}

/** Zusammenfassen endständiger Gruppen (layout.collapse; NO2 immer). Liefert Atom → Text-Vorlage. */
function collapsePlan(ctx: Ctx): Map<number, { atoms: number[]; right: string; left: string; mainVia?: number }> {
  const { p, chem } = ctx;
  const plan = new Map<number, { atoms: number[]; right: string; left: string; mainVia?: number }>();
  const c = ctx.layout.collapse;
  const allow = (k: CollapseKind) => c === true || (Array.isArray(c) && c.includes(k));
  const ord = (a: number, b: number) => ctx.bondOrder.get(key(a, b)) ?? 1;
  const isLeaf = (i: number) => childrenOf(p, i).length === 0 && !ctx.ringOf[i];
  for (const a of p.atoms) {
    // Nitrogruppe N(+)(=O)O(-) → NO2
    if (a.el === 'N' && chem.atoms[a.i].charge === 1) {
      const os = childrenOf(p, a.i).filter((k) => p.atoms[k].el === 'O' && isLeaf(k));
      if (os.length === 2 && os.some((k) => chem.atoms[k].charge === -1) && os.some((k) => ord(a.i, k) === 2)) plan.set(a.i, { atoms: [a.i, ...os], right: 'NO2', left: 'O2N' });
      continue;
    }
    if (a.el !== 'C' || ctx.ringOf[a.i] !== null) continue;
    const kids = childrenOf(p, a.i);
    const h = chem.atoms[a.i].h;
    const leafO = kids.filter((k) => p.atoms[k].el === 'O' && isLeaf(k));
    const dblO = leafO.filter((k) => ord(a.i, k) === 2);
    const ohO = leafO.filter((k) => ord(a.i, k) === 1 && chem.atoms[k].h === 1);
    const leafN = kids.filter((k) => p.atoms[k].el === 'N' && isLeaf(k));
    // Atom-Eltern als endständiges Heteroatom (Formel beginnt mit O=C… oder OC(=O)…)
    const par = a.parent;
    const parentLeafO = par !== null && p.atoms[par].el === 'O' && p.atoms[par].parent === null && childrenOf(p, par).length === 1;
    const oxygens = [...dblO, ...ohO, ...(parentLeafO ? [par!] : [])];
    const dbl = dblO.length + (parentLeafO && ord(a.i, par!) === 2 ? 1 : 0);
    const oh = ohO.length + (parentLeafO && ord(a.i, par!) === 1 ? 1 : 0);
    if (dbl === 1 && oh === 1 && h === 0) { if (allow('COOH')) plan.set(a.i, { atoms: [a.i, ...oxygens], right: 'COOH', left: 'HOOC' }); }
    else if (dbl === 1 && oh === 1 && h === 1 && p.atoms.length === 3) { if (allow('COOH')) plan.set(a.i, { atoms: [a.i, ...oxygens], right: 'HCOOH', left: 'HCOOH' }); }
    else if (dbl === 1 && oh === 0 && h === 1) { if (allow('CHO')) plan.set(a.i, { atoms: [a.i, ...oxygens], right: 'CHO', left: 'OHC' }); }
    else if (dbl === 0 && oh === 1 && h === 2 && kids.length + (par !== null ? 1 : 0) === 2) {
      if (allow('CH2OH')) plan.set(a.i, { atoms: [a.i, ...oxygens], right: 'CH2OH', left: 'HOCH2' });
    }
    else if (dbl === 1 && oh === 0 && h === 0) {
      // Keton (–CO–) oder Ester (–COO–): Hauptkette läuft weiter
      const m = a.main;
      if (m !== null && p.atoms[m].el === 'O' && !dblO.includes(m) && chem.atoms[m].h === 0 && p.atoms[m].main !== null)
        allow('COO') && plan.set(a.i, { atoms: [a.i, ...oxygens, m], right: 'COO', left: 'OOC', mainVia: m });
      else if (m !== null && p.atoms[m].el === 'N' && isLeaf(m) && chem.atoms[m].h === 2)
        allow('CONH2') && plan.set(a.i, { atoms: [a.i, ...oxygens, m], right: 'CONH2', left: 'H2NOC' });
      else if (!parentLeafO && allow('CO')) plan.set(a.i, { atoms: [a.i, ...oxygens], right: 'CO', left: 'CO' });
    } else if (leafN.length === 1 && ord(a.i, leafN[0]) === 3 && h === 0 && allow('CN'))
      plan.set(a.i, { atoms: [a.i, leafN[0]], right: 'CN', left: 'NC' });
  }
  return plan;
}

function buildNodes(ctx: Ctx): void {
  const { p, chem } = ctx;
  const plan = collapsePlan(ctx);
  const owner = new Map<number, number>(); // Atom → Ankeratom der Sammelgruppe
  for (const [anchor, c] of plan) for (const at of c.atoms) owner.set(at, anchor);
  const nodeOfAtom = new Array<number>(p.atoms.length).fill(-1);

  // Knoten in Baumreihenfolge anlegen
  const visit = (i: number, parentNode: number | null, isMain: boolean) => {
    const anchor = owner.get(i) ?? i;
    if (nodeOfAtom[anchor] >= 0) {
      // Atom gehört zu bereits angelegter Sammelgruppe – Kinder dort einhängen
      for (const k of childrenOf(p, i)) if (!plan.get(anchor)?.atoms.includes(k)) visit(k, nodeOfAtom[anchor], k === p.atoms[i].main);
      return;
    }
    const c = plan.get(anchor);
    const atoms = c ? c.atoms : [i];
    const n: Node = {
      id: ctx.nodes.length,
      atoms,
      anchor,
      segs: null,
      ax: 0,
      w: 0,
      x: 0,
      y: 0,
      ring: ctx.ringOf[anchor],
      parent: parentNode,
      main: null,
      branches: [],
    };
    ctx.nodes.push(n);
    for (const at of atoms) nodeOfAtom[at] = n.id;
    if (parentNode !== null) {
      if (isMain) ctx.nodes[parentNode].main = n.id;
      else ctx.nodes[parentNode].branches.push(n.id);
    }
    // Kinder: Äste zuerst, Hauptkette zuletzt (Reihenfolge wie im SMILES)
    const groupAtoms = new Set(atoms);
    const order: { k: number; main: boolean }[] = [];
    for (const at of atoms) {
      const pa = p.atoms[at];
      for (const b of pa.branches) if (!groupAtoms.has(b)) order.push({ k: b, main: false });
      if (pa.main !== null && !groupAtoms.has(pa.main)) {
        const viaMain = at === anchor || (c?.mainVia !== undefined && at === c.mainVia);
        order.push({ k: pa.main, main: viaMain });
      }
    }
    // Wurzel-Sauerstoff einer Sammelgruppe (O=C…) hat den Anker als Hauptkind – kein Sonderfall nötig
    for (const o of order) visit(o.k, n.id, o.main);
  };
  // Wurzel: wenn das erste Atom in einer Sammelgruppe steckt, beim Anker beginnen
  const root = owner.get(0) ?? 0;
  if (root !== 0) {
    // Formel beginnt mit dem Heteroatom einer Sammelgruppe (z. B. OC(=O)…): beim C-Atom anfangen
    visit(root, null, true);
  } else visit(0, null, true);
  ctx.nodeOf = nodeOfAtom;
  if (nodeOfAtom.some((x) => x < 0)) throw new Error('Interner Fehler: nicht jedes Atom hat einen Knoten');

  // Beschriftungen
  for (const n of ctx.nodes) {
    const c = plan.get(n.anchor);
    const a = chem.atoms[n.anchor];
    if (c) continue; // Text hängt von der Richtung ab → nach dem Layout
    if (n.ring !== null && a.el === 'C') continue; // Ringecke ohne Beschriftung
    const lab = atomLabel(a.el, a.h, a.charge, false);
    n.segs = lab.segs;
    n.ax = lab.ax;
    n.w = segsWidth(lab.segs);
  }
  for (const [anchor, c] of plan) {
    const n = ctx.nodes[nodeOfAtom[anchor]];
    n.segs = textSegs(c.right);
    n.ax = segWidth({ t: 'C', k: 'n' }) / 2;
    n.w = segsWidth(n.segs);
  }
}

// ── Layout ───────────────────────────────────────────────────────────────────

type Dir = P;
const R: Dir = [1, 0];
const L: Dir = [-1, 0];
const U: Dir = [0, -1];
const D: Dir = [0, 1];
const same = (a: Dir, b: Dir) => Math.abs(a[0] - b[0]) < 1e-6 && Math.abs(a[1] - b[1]) < 1e-6;
const perp = (d: Dir): [Dir, Dir] => (Math.abs(d[0]) > 0.5 ? [U, D] : [L, R]);
const SIDE: Record<string, Dir> = { up: U, down: D, left: L, right: R };

/** Abstand vom Anker bis zum Rand der Beschriftung in Richtung d */
function extent(n: Node, d: Dir): number {
  if (!n.segs) return 0;
  const l = n.ax;
  const r = n.w - n.ax;
  const ex = d[0] > 0 ? r : d[0] < 0 ? l : Infinity;
  const ey = d[1] !== 0 ? HALF : Infinity;
  const tx = Math.abs(d[0]) > 1e-6 ? ex / Math.abs(d[0]) : Infinity;
  const ty = Math.abs(d[1]) > 1e-6 ? ey / Math.abs(d[1]) : Infinity;
  return Math.min(tx, ty);
}

function placeNext(a: Node, b: Node, d: Dir): void {
  if (!a.segs && !b.segs) {
    b.x = a.x + d[0] * RING_R;
    b.y = a.y + d[1] * RING_R;
    return;
  }
  const axis = Math.abs(d[0]) < 1e-6 || Math.abs(d[1]) < 1e-6;
  if (axis && a.segs && b.segs) {
    if (d[0] > 0) b.x = a.x + (a.w - a.ax) + BOND + b.ax;
    else if (d[0] < 0) b.x = a.x - a.ax - BOND - (b.w - b.ax);
    else b.x = a.x;
    b.y = d[1] === 0 ? a.y : a.y + d[1] * ROW;
    return;
  }
  const len = extent(a, d) + extent(b, [-d[0], -d[1]]) + (a.segs && b.segs ? BOND : RING_SUB + GAP);
  b.x = a.x + d[0] * len;
  b.y = a.y + d[1] * len;
}

interface Placement {
  /** Bindungen, die gezeichnet werden: Knotenpaar */
  edges: [number, number][];
}

/**
 * Legt alle Knoten aus. choices: Seitenwahl je Ast (0/1), in fester Reihenfolge verbraucht.
 */
function layoutOnce(ctx: Ctx, choices: number[], usedChoices: { n: number }): Placement {
  const { nodes, layout } = ctx;
  const edges: [number, number][] = [];
  let ci = 0;
  const pick = () => {
    const c = choices[ci] ?? 0;
    ci++;
    return c;
  };
  const placedRing = new Set<number>();

  const placeRing = (ringIdx: number, entry: Node, inDir: Dir | null) => {
    placedRing.add(ringIdx);
    const members = ctx.rings[ringIdx].map((a) => nodes[ctx.nodeOf[a]]);
    const n = members.length;
    const rr = RING_R / (2 * Math.sin(Math.PI / n)); // Umkreisradius bei Kantenlänge RING_R
    let start: number; // Winkel des Eintrittsknotens
    let cx: number;
    let cy: number;
    if (inDir) {
      cx = entry.x + inDir[0] * rr;
      cy = entry.y + inDir[1] * rr;
      start = Math.atan2(entry.y - cy, entry.x - cx);
    } else {
      // Wurzelring: erstes Ringatom mit Substituent nach oben
      const firstSub = members.findIndex((m) => m.branches.length || (m.main !== null && nodes[m.main].ring !== ringIdx));
      const k = Math.max(0, firstSub);
      start = -Math.PI / 2 - (k * 2 * Math.PI) / n;
      cx = entry.x - rr * Math.cos(start);
      cy = entry.y - rr * Math.sin(start);
    }
    members.forEach((m, i) => {
      const ang = start + (i * 2 * Math.PI) / n;
      m.x = cx + rr * Math.cos(ang);
      m.y = cy + rr * Math.sin(ang);
    });
    for (let i = 0; i < n; i++) edges.push([members[i].id, members[(i + 1) % n].id]);
    // Substituenten radial
    for (const m of members) {
      const subs = [...m.branches, ...(m.main !== null ? [m.main] : [])].filter((k) => nodes[k].ring !== ringIdx);
      const u: Dir = [(m.x - cx) / rr, (m.y - cy) / rr];
      subs.forEach((k, j) => {
        let d = u;
        if (subs.length > 1) {
          const rot = (j === 0 ? -1 : 1) * 0.45;
          d = [u[0] * Math.cos(rot) - u[1] * Math.sin(rot), u[0] * Math.sin(rot) + u[1] * Math.cos(rot)];
        }
        const child = nodes[k];
        if (child.ring !== null && !placedRing.has(child.ring)) {
          // direkt angehängter zweiter Ring (z. B. Biphenyl)
          child.x = m.x + d[0] * RING_R;
          child.y = m.y + d[1] * RING_R;
          edges.push([m.id, child.id]);
          placeRing(child.ring, child, d);
          return;
        }
        placeNext(m, child, d);
        edges.push([m.id, child.id]);
        // Kette nach dem ersten Substituenten: waagrecht weiter
        const cont: Dir = Math.abs(d[0]) > 0.35 ? (d[0] > 0 ? R : L) : R;
        placeChain(child, cont, Math.abs(d[0]) > 0.35 ? cont : d);
      });
    }
  };

  /** Knoten n ist platziert; seine Kinder auslegen. chainDir: Richtung der Kette, in der n liegt. */
  const placeChain = (n: Node, chainDir: Dir, _arrive: Dir) => {
    if (n.ring !== null) return; // Ringatome werden von placeRing erledigt
    const kids: { k: number; main: boolean }[] = [
      ...n.branches.map((k) => ({ k, main: false })),
      ...(n.main !== null ? [{ k: n.main, main: true }] : []),
    ];
    const [s1, s2] = perp(chainDir);
    const free: Dir[] = [];
    // freie Richtungen in Vorzugsreihenfolge
    // Richtung zurück zum Elternknoten (bei Ring-Substituenten schräg)
    const back: Dir = [-_arrive[0], -_arrive[1]];
    const hasParent = n.parent !== null;
    let mainDir: Dir | null = null;
    if (n.main !== null) mainDir = chainDir;
    const sideOrder: Dir[] = [s1, s2];
    const taken: Dir[] = [...(mainDir ? [mainDir] : []), ...(hasParent ? [back] : [])];
    const hinted = new Map<number, Dir>();
    for (const { k, main } of kids) {
      if (main) continue;
      const h = layout.sides?.[String(nodes[k].anchor)];
      if (h) hinted.set(k, SIDE[h]);
    }
    for (const d of hinted.values()) taken.push(d);
    const branchKids = kids.filter((x) => !x.main);
    // Reihenfolge der freien Seiten: Wahl (0 = s1 zuerst, 1 = s2 zuerst)
    const needChoice = branchKids.filter((x) => !hinted.has(x.k)).length > 0;
    let sides = sideOrder;
    if (needChoice) {
      usedChoices.n++;
      if (pick() === 1) sides = [s2, s1];
    }
    for (const d of [...sides, chainDir, [-chainDir[0], -chainDir[1]] as Dir]) if (!taken.some((t) => same(t, d))) free.push(d);
    for (const { k, main } of kids) {
      const child = nodes[k];
      let d: Dir;
      if (main) d = chainDir;
      else d = hinted.get(k) ?? free.shift() ?? s1;
      if (child.ring !== null && !placedRing.has(child.ring)) {
        // Kette läuft in einen Ring
        const len = extent(n, d) + RING_SUB + GAP;
        child.x = n.x + d[0] * len;
        child.y = n.y + d[1] * len;
        edges.push([n.id, child.id]);
        placeRing(child.ring, child, d);
        continue;
      }
      placeNext(n, child, d);
      edges.push([n.id, child.id]);
      // Äste laufen in ihrer eigenen Richtung weiter
      placeChain(child, d, d);
    }
  };

  const root = nodes[0];
  root.x = 0;
  root.y = 0;
  const dir0: Dir = layout.dir === 'v' ? D : R;
  if (root.ring !== null) placeRing(root.ring, root, null);
  else placeChain(root, dir0, dir0);
  // Ringschlüsse innerhalb eines Rings sind schon als Ringkanten erfasst; doppelte Kanten entfernen
  const seen = new Set<string>();
  const uniq = edges.filter(([a, b]) => {
    const k2 = key(a, b);
    if (seen.has(k2) || a === b) return false;
    seen.add(k2);
    return true;
  });
  return { edges: uniq };
}

// ── Bewertung (Überschneidungen) ─────────────────────────────────────────────

interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
function boxOf(n: Node, pad = 0): Box {
  if (!n.segs) return { x0: n.x - 2 - pad, y0: n.y - 2 - pad, x1: n.x + 2 + pad, y1: n.y + 2 + pad };
  return { x0: n.x - n.ax - pad, y0: n.y - HALF - pad, x1: n.x - n.ax + n.w + pad, y1: n.y + HALF + pad };
}
const overlap = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;

function segBox(p: P, q: P, b: Box): boolean {
  // Strecke schneidet Rechteck? (Liang-Barsky)
  let t0 = 0;
  let t1 = 1;
  const dx = q[0] - p[0];
  const dy = q[1] - p[1];
  const clip = (pp: number, qq: number) => {
    if (Math.abs(pp) < 1e-9) return qq >= 0;
    const r = qq / pp;
    if (pp < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
    return true;
  };
  return clip(-dx, p[0] - b.x0) && clip(dx, b.x1 - p[0]) && clip(-dy, p[1] - b.y0) && clip(dy, b.y1 - p[1]) && t0 < t1;
}
function segsCross(a: P, b: P, c: P, d: P): boolean {
  const o = (p: P, q: P, r: P) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0;
}

function score(nodes: Node[], edges: [number, number][]): number {
  let s = 0;
  const boxes = nodes.map((n) => boxOf(n, 2));
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      if (!nodes[i].segs && !nodes[j].segs) continue;
      if (overlap(boxes[i], boxes[j])) s += 10;
    }
  for (const [a, b] of edges) {
    const p: P = [nodes[a].x, nodes[a].y];
    const q: P = [nodes[b].x, nodes[b].y];
    for (let i = 0; i < nodes.length; i++) {
      if (i === a || i === b || !nodes[i].segs) continue;
      if (segBox(p, q, boxOf(nodes[i], 1))) s += 5;
    }
  }
  for (let i = 0; i < edges.length; i++)
    for (let j = i + 1; j < edges.length; j++) {
      const [a, b] = edges[i];
      const [c, d] = edges[j];
      if (a === c || a === d || b === c || b === d) continue;
      if (segsCross([nodes[a].x, nodes[a].y], [nodes[b].x, nodes[b].y], [nodes[c].x, nodes[c].y], [nodes[d].x, nodes[d].y])) s += 5;
    }
  return s;
}

// ── Stereo-Prüfung für Fischer-Projektionen ──────────────────────────────────

/** Liefert die Stereozentren, deren gezeichnete Anordnung nicht zum SMILES passt. */
function fischerMismatches(ctx: Ctx): number[] {
  const { p, nodes } = ctx;
  const bad: number[] = [];
  for (const a of p.atoms) {
    if (!a.chiral) continue;
    const n = nodes[ctx.nodeOf[a.i]];
    const pos = (nb: number | 'H'): [number, number, number] => {
      if (nb === 'H') throw new Error(`Fischer-Projektion: bitte H am Stereozentrum ${a.i} als [H] ausschreiben`);
      const m = nodes[ctx.nodeOf[nb]];
      const dx = m.x - n.x;
      const dy = n.y - m.y; // nach oben positiv
      const horizontal = Math.abs(dx) > Math.abs(dy);
      return [Math.sign(dx), Math.sign(dy), horizontal ? 1 : -1];
    };
    if (chiralityFromCoords(a.order, pos) !== a.chiral) bad.push(a.i);
  }
  return bad;
}

// ── Zeichnen ─────────────────────────────────────────────────────────────────

function textSvg(n: Node): string {
  if (!n.segs) return '';
  let state = 0;
  const spans = n.segs
    .map((s) => {
      const target = s.k === 'sub' ? 0.24 * FS : s.k === 'sup' ? -0.36 * FS : 0;
      const dy = target - state;
      state = target;
      const fs = s.k === 'n' ? '' : ` font-size="${f(FS * SUB)}"`;
      return `<tspan${dy ? ` dy="${f(dy)}"` : ''}${fs}>${s.t}</tspan>`;
    })
    .join('');
  // Grundlinie: Mitte der Großbuchstaben liegt bei y (Inter: Versalhöhe ≈ 0,73 em)
  return `<text x="${f(n.x - n.ax)}" y="${f(n.y + 0.36 * FS)}">${spans}</text>`;
}

/** Endpunkt einer Bindung am Rand der Beschriftung (plus Luft). */
function clipAt(n: Node, toward: P): P {
  if (!n.segs) return [n.x, n.y];
  const dx = toward[0] - n.x;
  const dy = toward[1] - n.y;
  const len = Math.hypot(dx, dy);
  const ux = dx / len;
  const uy = dy / len;
  // tiefgestellte Ziffer am Rand: etwas mehr Luft, sonst „klebt“ der Strich an der 3 von CH3
  const subL = n.segs[0].k === 'sub' ? 1.5 : 0;
  const subR = n.segs[n.segs.length - 1].k === 'sub' ? 1.5 : 0;
  const l = n.ax + GAP + subL;
  const r = n.w - n.ax + GAP + subR;
  const ex = ux > 0 ? r : l;
  const tx = Math.abs(ux) > 1e-6 ? ex / Math.abs(ux) : Infinity;
  const ty = Math.abs(uy) > 1e-6 ? (CLIP_H + GAP) / Math.abs(uy) : Infinity;
  const t = Math.min(tx, ty);
  return [n.x + ux * t, n.y + uy * t];
}

function lineSvg(a: P, b: P, w = 1.5): string {
  return `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" stroke-width="${w}"/>`;
}

export function bondSvg(a: P, b: P, order: number, inner?: P): string {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  const off = (p: P, o: number): P => [p[0] + nx * o, p[1] + ny * o];
  if (order === 1) return lineSvg(a, b);
  if (order === 2 && inner) {
    // Ring: zweite Linie nach innen versetzt und verkürzt
    const side = Math.sign((inner[0] - a[0]) * nx + (inner[1] - a[1]) * ny) || 1;
    const sh = 0.16;
    const a2: P = [a[0] + dx * sh, a[1] + dy * sh];
    const b2: P = [b[0] - dx * sh, b[1] - dy * sh];
    return lineSvg(a, b) + lineSvg(off(a2, side * 4), off(b2, side * 4), 1.4);
  }
  if (order === 2) return lineSvg(off(a, 1.8), off(b, 1.8), 1.3) + lineSvg(off(a, -1.8), off(b, -1.8), 1.3);
  return lineSvg(a, b, 1.2) + lineSvg(off(a, 2.8), off(b, 2.8), 1.2) + lineSvg(off(a, -2.8), off(b, -2.8), 1.2);
}

export interface DrawResult extends Drawing {
  ctx: Ctx;
  edges: [number, number][];
}

export function drawCondensed(p: Parsed, chem: Chem, layout: Layout = {}): DrawResult {
  if (p.atoms.length !== chem.atoms.length) throw new Error(`Atomzahl SMILES-Leser (${p.atoms.length}) ≠ RDKit (${chem.atoms.length})`);
  for (const a of p.atoms) if (a.el !== chem.atoms[a.i].el) throw new Error(`Atom ${a.i}: ${a.el} ≠ ${chem.atoms[a.i].el}`);
  const bondOrder = new Map<string, number>();
  for (const b of chem.bonds) bondOrder.set(key(b.a, b.b), b.order);
  const rings = findRings(p);
  const ringOf: (number | null)[] = new Array(p.atoms.length).fill(null);
  rings.forEach((r, i) =>
    r.forEach((a) => {
      if (ringOf[a] !== null) throw new Error('Kondensierte Ringe (gemeinsame Atome) werden nicht unterstützt');
      ringOf[a] = i;
    }),
  );
  const ctx: Ctx = { p, chem, layout, nodes: [], nodeOf: [], rings, ringOf, bondOrder };
  buildNodes(ctx);

  // H-Seite für Heteroatome: links, wenn nur nach rechts gebunden (HO–, H2N–)
  // Variantensuche über die Seitenwahl der Äste
  const probe = { n: 0 };
  layoutOnce(ctx, [], probe);
  const k = probe.n;
  let best: { s: number; choices: number[] } | null = null;
  const combos = k <= 10 ? 1 << k : 1;
  for (let mask = 0; mask < combos; mask++) {
    const choices = Array.from({ length: k }, (_, i) => (mask >> i) & 1);
    const pl = layoutOnce(ctx, choices, { n: 0 });
    let s = score(ctx.nodes, pl.edges) + choices.reduce((a, c) => a + c * 0.01, 0);
    if (layout.fischer) s += fischerMismatches(ctx).length * 100;
    if (!best || s < best.s) best = { s, choices };
    if (s === 0) break;
  }
  const placement = layoutOnce(ctx, best!.choices, { n: 0 });
  if (layout.fischer) {
    const bad = fischerMismatches(ctx);
    if (bad.length) throw new Error(`Fischer-Projektion passt nicht zur Stereo-Angabe an Atom ${bad.join(', ')}`);
  }
  if (best!.s >= 1) throw new Error(`Layout mit Überschneidungen (Wert ${best!.s}) – Seiten über layout.sides vorgeben`);

  // Beschriftungen, die von der Richtung abhängen: H links bei Heteroatomen, die nur nach rechts binden
  const plan = collapsePlan(ctx);
  for (const n of ctx.nodes) {
    if (!n.segs) continue;
    const nbs = placement.edges.filter(([a, b]) => a === n.id || b === n.id).map(([a, b]) => ctx.nodes[a === n.id ? b : a]);
    const onlyRight = nbs.length === 1 && nbs[0].x > n.x + 1 && Math.abs(nbs[0].y - n.y) < 1;
    const c = plan.get(n.anchor);
    if (c && onlyRight && c.left !== c.right) {
      // Text nach links verlängert (HOOC–, OHC–): Anker bleibt am C
      n.segs = textSegs(c.left);
      n.w = segsWidth(n.segs);
      n.ax = n.w - segWidth({ t: 'C', k: 'n' }) / 2;
    } else if (!c && onlyRight && chem.atoms[n.anchor].el !== 'C' && chem.atoms[n.anchor].h > 0) {
      const a = chem.atoms[n.anchor];
      const lab = atomLabel(a.el, a.h, a.charge, true);
      n.segs = lab.segs;
      n.ax = lab.ax;
      n.w = segsWidth(lab.segs);
    }
  }
  // nach Textänderung: linke Endknoten so verschieben, dass der Strich wieder BOND lang ist
  for (const [a, b] of placement.edges) {
    const A = ctx.nodes[a];
    const B = ctx.nodes[b];
    if (!A.segs || !B.segs || Math.abs(A.y - B.y) > 1) continue;
    const [left, right] = A.x < B.x ? [A, B] : [B, A];
    const isLeaf = placement.edges.filter(([x, y]) => x === left.id || y === left.id).length === 1;
    if (isLeaf) left.x = right.x - right.ax - BOND - (left.w - left.ax);
  }

  // Zeichnen
  let body = '';
  const ringCenter = (ri: number): P => {
    const ms = ctx.rings[ri].map((a) => ctx.nodes[ctx.nodeOf[a]]);
    return [ms.reduce((s, m) => s + m.x, 0) / ms.length, ms.reduce((s, m) => s + m.y, 0) / ms.length];
  };
  const bonds: string[] = [];
  for (const [a, b] of placement.edges) {
    const A = ctx.nodes[a];
    const B = ctx.nodes[b];
    // Bindungsordnung zwischen den Atomen der beiden Knoten
    let order = 1;
    for (const x of A.atoms) for (const y of B.atoms) if (bondOrder.has(key(x, y))) order = bondOrder.get(key(x, y))!;
    const pa = clipAt(A, [B.x, B.y]);
    const pb = clipAt(B, [A.x, A.y]);
    const inRing = A.ring !== null && A.ring === B.ring;
    bonds.push(bondSvg(pa, pb, order, inRing ? ringCenter(A.ring!) : undefined));
  }
  body += `<g class="mol-bonds" fill="none" stroke="currentColor" stroke-linecap="round">${bonds.join('')}</g>`;
  body += `<g class="mol-labels" fill="currentColor" stroke="none">${ctx.nodes.map(textSvg).join('')}</g>`;

  // Abmessungen
  const xs: number[] = [];
  const ys: number[] = [];
  for (const n of ctx.nodes) {
    const b = boxOf(n);
    xs.push(b.x0, b.x1);
    ys.push(b.y0, b.y1 + (n.segs?.some((s) => s.k === 'sub') ? 3 : 0));
  }
  const pad = 6;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const width = Math.ceil(Math.max(...xs) + pad - minX);
  const height = Math.ceil(Math.max(...ys) + pad - minY);
  // in den positiven Bereich verschieben
  for (const n of ctx.nodes) {
    n.x -= minX;
    n.y -= minY;
  }
  body = `<g transform="translate(${f(-minX)} ${f(-minY)})">${body}</g>`;
  return { width, height, body, nodes: ctx.nodes, ctx, edges: placement.edges };
}

/** Lesbare Beschreibung der Struktur (für Screenreader), ohne den Namen zu verraten: CH3–CH(OH)–CH3 */
export function describe(r: DrawResult): string {
  const { nodes, ctx } = r;
  const text = (n: Node) => (n.segs ? n.segs.map((s) => s.t).join('') : 'C');
  const ord = (a: Node, b: Node) => {
    for (const x of a.atoms) for (const y of b.atoms) if (ctx.bondOrder.has(key(x, y))) return ctx.bondOrder.get(key(x, y))!;
    return 1;
  };
  const sym = (o: number) => (o === 2 ? '=' : o === 3 ? '≡' : '–');
  const seenRing = new Set<number>();
  const walk = (n: Node): string => {
    if (n.ring !== null) {
      if (seenRing.has(n.ring)) return '';
      seenRing.add(n.ring);
      const members = ctx.rings[n.ring].map((a) => nodes[ctx.nodeOf[a]]);
      const aromatic = members.length === 6 && ctx.rings[n.ring].every((a) => ctx.p.atoms[a].aromatic || ctx.chem.atoms[a].el === 'C');
      const subs = members.flatMap((m) => [...m.branches, ...(m.main !== null ? [m.main] : [])].filter((k) => nodes[k].ring !== n.ring).map((k) => sym(ord(m, nodes[k])) + walk(nodes[k])));
      const name = aromatic && members.every((m) => !m.segs) ? 'Benzolring' : `Ring aus ${members.length} Atomen`;
      return `[${name}${subs.length ? ' mit ' + subs.join(', ') : ''}]`;
    }
    let s = text(n);
    for (const b of n.branches) s += `(${sym(ord(n, nodes[b])).replace('–', '')}${walk(nodes[b])})`;
    if (n.main !== null) s += sym(ord(n, nodes[n.main])) + walk(nodes[n.main]);
    return s;
  };
  return walk(nodes[0]);
}
