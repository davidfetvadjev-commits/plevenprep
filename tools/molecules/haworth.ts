/**
 * Haworth-Projektion für ringförmige Zucker (Fünf- und Sechsring mit Ring-Sauerstoff).
 *
 * Oben/unten wird nicht von Hand festgelegt, sondern aus den Stereo-Angaben (@/@@) im SMILES
 * berechnet: Der Ring wird gedanklich von oben betrachtet (x rechts, y nach hinten, z nach oben);
 * für jeden Substituenten wird geprüft, welche Lage zur Chiralitätsangabe passt.
 * Das anomere C-Atom (am Ring-O, mit O-Substituent) steht immer rechts, der Ring-O hinten.
 * Disaccharide mit (1→4)-Verknüpfung: zwei Ringe nebeneinander, dazwischen die O-Brücke.
 */
import type { Chem } from './chem';
import { bondSvg, FS, segsWidth, segWidth, type Node, type Seg } from './draw';
import type { FoundGroup } from './groups';
import { chiralityFromCoords, type Parsed } from './smiles';

type P = [number, number];
const f = (n: number) => +n.toFixed(1);

/** Lage der Ringatome von oben gesehen (für die Stereo-Rechnung) und in der Zeichnung. */
const GEOM = {
  6: {
    // Reihenfolge: O, anomeres C, vorne rechts, vorne links, links, hinten links
    top: [[0.5, 0.87], [1, 0], [0.5, -0.87], [-0.5, -0.87], [-1, 0], [-0.5, 0.87]] as P[],
    draw: [[120, 34], [152, 66], [122, 100], [60, 100], [30, 66], [68, 34]] as P[],
    front: [2, 3], // dicke Vorderkante
    wedges: [[1, 2], [4, 3]], // Keile von hinten nach vorne
  },
  5: {
    top: [[0, 1], [0.95, 0.31], [0.59, -0.81], [-0.59, -0.81], [-0.95, 0.31]] as P[],
    draw: [[92, 38], [154, 66], [126, 110], [58, 110], [30, 66]] as P[],
    front: [2, 3],
    wedges: [[1, 2], [4, 3]],
  },
} as const;

const SUB_LEN = 20;
/** kürzer, wenn der Substituent ins Ringinnere zeigt (vorne nach oben, hinten nach unten) */
const SUB_LEN_IN = 13;
/** Disaccharid: Abstand zwischen C1 (links) und C4 (rechts) und Länge der senkrechten Striche zur O-Brücke */
const BRIDGE_GAP = 48;
const BRIDGE_STUB = 16;

function textSegs(s: string): Seg[] {
  const out: Seg[] = [];
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    const k: Seg['k'] = /\d/.test(c) && i > 0 ? 'sub' : 'n';
    if (out.length && out[out.length - 1].k === k) out[out.length - 1].t += c;
    else out.push({ t: c, k });
  }
  return out;
}

export interface HaworthResult {
  width: number;
  height: number;
  body: string;
  nodes: Node[];
  nodeOf: number[];
  edges: [number, number][];
  groups: FoundGroup[];
  /** Beschreibung für Screenreader (ohne Namen) */
  desc: string;
}

type Sub = { atom: number | 'H'; up: boolean };
interface RingInfo {
  /** O, anomeres C, dann weiter um den Ring */
  order: number[];
  n: 5 | 6;
  O: number;
  anomeric: number;
  subsOf: Map<number, Sub[]>;
  /** Verschiebung der Zeichnung (zweiter Ring rechts) */
  off: P;
}

/** Atome eines Rings in Umlaufreihenfolge, über die Elternkette vom Ringschluss-Atom zurück. */
function ringPath(p: Parsed, bi: number): number[] {
  const { a, b } = p.bonds[bi];
  const path: number[] = [];
  for (let c: number | null = b; c !== null && c !== a; c = p.atoms[c].parent) path.push(c);
  if (path[path.length - 1] === undefined || p.atoms[path[path.length - 1]].parent !== a) throw new Error('Haworth: Ring muss im SMILES zusammenhängend geschrieben sein');
  path.push(a);
  return path.reverse();
}

/**
 * Haworth-Projektion eines Monosaccharids (ein Ring) oder eines Disaccharids mit
 * (1→4)-Verknüpfung (zwei Ringe, verbunden über eine Sauerstoffbrücke).
 * Links steht der Ring, dessen anomeres C an der Brücke hängt, rechts der Ring, dessen C4 sie trägt.
 */
export function drawHaworth(p: Parsed, chem: Chem): HaworthResult {
  const nbs = (i: number) => p.bonds.filter((bd) => bd.a === i || bd.b === i).map((bd) => (bd.a === i ? bd.b : bd.a));
  const rings = p.ringBonds.map((bi) => ringPath(p, bi));
  if (rings.length < 1 || rings.length > 2) throw new Error('Haworth: ein oder zwei Ringe erwartet');
  const ringOf = new Map<number, number>();
  rings.forEach((r, ri) => r.forEach((at) => ringOf.set(at, ri)));

  // Sauerstoffbrücke (glykosidische Bindung) zwischen zwei Ringen
  let bridge: { o: number; donor: number; acceptor: number } | null = null;
  if (rings.length === 2) {
    for (const at of p.atoms) {
      if (at.el !== 'O' || ringOf.has(at.i)) continue;
      const ns = nbs(at.i);
      if (ns.length !== 2 || !ns.every((x) => ringOf.has(x)) || ringOf.get(ns[0]) === ringOf.get(ns[1])) continue;
      // Donor = anomeres C (Nachbar des Ring-Sauerstoffs)
      const nextToRingO = (c: number) => nbs(c).some((x) => p.atoms[x].el === 'O' && ringOf.get(x) === ringOf.get(c));
      const [d, a] = nextToRingO(ns[0]) ? [ns[0], ns[1]] : [ns[1], ns[0]];
      bridge = { o: at.i, donor: d, acceptor: a };
    }
    if (!bridge) throw new Error('Haworth: keine O-Brücke zwischen den Ringen gefunden');
  }

  const analyze = (ring: number[]): Omit<RingInfo, 'off'> => {
    const n = ring.length as 5 | 6;
    if (n !== 5 && n !== 6) throw new Error('Haworth: nur Fünf- und Sechsringe');
    const inRing = new Set(ring);
    const exo = (i: number) => nbs(i).filter((j) => !inRing.has(j));
    const ringNbs = (i: number) => nbs(i).filter((j) => inRing.has(j));
    const ringO = ring.filter((i) => p.atoms[i].el === 'O');
    if (ringO.length !== 1) throw new Error('Haworth: Ring braucht genau einen Sauerstoff');
    const O = ringO[0];
    // anomeres C: Nachbar des Ring-O mit Sauerstoff-Substituent (bevorzugt der an der Brücke)
    const cands = ringNbs(O).filter((c) => exo(c).some((x) => p.atoms[x].el === 'O'));
    const anomeric = cands.find((c) => bridge && exo(c).includes(bridge.o)) ?? cands.find((c) => !(bridge && exo(c).includes(bridge.o)));
    if (anomeric === undefined) throw new Error('Haworth: kein anomeres C-Atom gefunden');
    const order = [O, anomeric];
    while (order.length < n) {
      const next = ringNbs(order[order.length - 1]).find((j) => !order.includes(j));
      if (next === undefined) throw new Error('Haworth: Ring nicht geschlossen');
      order.push(next);
    }
    const g = GEOM[n];
    const topOf = new Map<number, P>(order.map((at, i) => [at, g.top[i]]));
    // Substituenten jedes Ring-C: welcher oben, welcher unten?
    const subsOf = new Map<number, Sub[]>();
    for (const c of order.slice(1)) {
      const heavy = exo(c);
      const hCount = chem.atoms[c].h; // implizite H (inkl. [C@H])
      const items: (number | 'H')[] = [...heavy, ...Array.from({ length: hCount }, () => 'H' as const)];
      if (items.length !== 2) throw new Error(`Haworth: Ring-C ${c} hat ${items.length} Substituenten`);
      const atom = p.atoms[c];
      if (!atom.chiral) {
        // z. B. 2-Desoxy: zwei H – je eins oben und unten
        if (heavy.length === 2 || (heavy.length === 1 && hCount === 1)) throw new Error(`Haworth: Stereo-Angabe an C ${c} fehlt`);
        subsOf.set(c, [
          { atom: items[0], up: true },
          { atom: items[1], up: false },
        ]);
        continue;
      }
      const [x, y] = items;
      const t = topOf.get(c)!;
      const pos = (nb: number | 'H'): [number, number, number] => {
        if (nb !== 'H' && inRing.has(nb)) {
          const q = topOf.get(nb)!;
          return [q[0] - t[0], q[1] - t[1], 0];
        }
        const r: [number, number, number] = [t[0] * 0.5, t[1] * 0.5, 0];
        const isX = nb === x || (nb === 'H' && x === 'H' && y !== 'H');
        return [r[0], r[1], isX ? 1 : -1];
      };
      const xUp = chiralityFromCoords(atom.order, pos) === atom.chiral;
      subsOf.set(c, [
        { atom: x, up: xUp },
        { atom: y, up: !xUp },
      ]);
    }
    return { order, n, O, anomeric, subsOf };
  };

  let infos: RingInfo[];
  if (!bridge) infos = [{ ...analyze(rings[0]), off: [0, 0] }];
  else {
    const b = bridge;
    const dRing = ringOf.get(b.donor)!;
    const A = analyze(rings[dRing]);
    const B = analyze(rings[1 - dRing]);
    if (A.anomeric !== b.donor) throw new Error('Haworth: Die Brücke muss am anomeren C des linken Rings hängen');
    if (B.order[4] !== b.acceptor) throw new Error('Haworth: nur (1→4)-Verknüpfung (C4 des rechten Rings) unterstützt');
    if (B.anomeric === b.acceptor) throw new Error('Haworth: (1→1)/(1→2)-Verknüpfung nicht unterstützt');
    const ax = GEOM[A.n].draw[1][0];
    const bx = GEOM[B.n].draw[4][0];
    infos = [
      { ...A, off: [0, 0] },
      { ...B, off: [ax + BRIDGE_GAP - bx, 0] },
    ];
  }
  const ringInfoOf = new Map<number, RingInfo>();
  for (const r of infos) for (const at of r.order) ringInfoOf.set(at, r);
  const local = (at: number): P => {
    const r = ringInfoOf.get(at)!;
    return GEOM[r.n].draw[r.order.indexOf(at)] as P;
  };
  const drawOf = (at: number): P => {
    const r = ringInfoOf.get(at)!;
    const l = local(at);
    return [l[0] + r.off[0], l[1] + r.off[1]];
  };
  const isRingO = (at: number) => infos.some((r) => r.O === at);

  // Zeichnen
  const nodes: Node[] = [];
  const nodeOf = new Array<number>(p.atoms.length).fill(-1);
  const edges: [number, number][] = [];
  const mk = (atoms: number[], segs: Seg[] | null, ax: number, x: number, y: number): Node => {
    const node: Node = { id: nodes.length, atoms, anchor: atoms[0] ?? -1, segs, ax, w: segs ? segsWidth(segs) : 0, x, y, ring: null, parent: null, main: null, branches: [] };
    nodes.push(node);
    atoms.forEach((at) => (nodeOf[at] = node.id));
    return node;
  };
  let lines = '';
  for (const r of infos) {
    const g = GEOM[r.n];
    for (const at of r.order) {
      const [x, y] = drawOf(at);
      if (at === r.O) {
        const segs = textSegs('O');
        mk([at], segs, segWidth(segs[0]) / 2, x, y);
      } else mk([at], null, 0, x, y);
    }
    // Ringkanten
    for (let i = 0; i < r.n; i++) {
      const A = r.order[i];
      const B = r.order[(i + 1) % r.n];
      edges.push([nodeOf[A], nodeOf[B]]);
      const pa = drawOf(A);
      const pb = drawOf(B);
      const isFront = g.front[0] === i && g.front[1] === (i + 1) % r.n;
      const wedge = g.wedges.find(([u, v]) => (u === i && v === (i + 1) % r.n) || (v === i && u === (i + 1) % r.n));
      if (isFront) lines += `<line x1="${pa[0]}" y1="${pa[1]}" x2="${pb[0]}" y2="${pb[1]}" stroke-width="6" stroke-linecap="butt"/>`;
      else if (wedge) {
        const back = drawOf(r.order[wedge[0]]);
        const front = drawOf(r.order[wedge[1]]);
        const dx = front[0] - back[0];
        const dy = front[1] - back[1];
        const len = Math.hypot(dx, dy);
        const nx = -dy / len;
        const ny = dx / len;
        const pts: P[] = [
          [back[0] + nx * 0.8, back[1] + ny * 0.8],
          [front[0] + nx * 3, front[1] + ny * 3],
          [front[0] - nx * 3, front[1] - ny * 3],
          [back[0] - nx * 0.8, back[1] - ny * 0.8],
        ];
        lines += `<polygon points="${pts.map((q) => q.map(f).join(',')).join(' ')}" fill="currentColor" stroke="none"/>`;
      } else lines += bondSvg(clipTo(pa, pb, A === r.O ? 9 : 0), clipTo(pb, pa, B === r.O ? 9 : 0), 1);
    }
  }

  // Substituenten
  for (const r of infos) {
    for (const c of r.order.slice(1)) {
      const [cx, cy] = drawOf(c);
      const [lx, lyLocal] = local(c);
      for (const s of r.subsOf.get(c)!) {
        if (bridge && s.atom === bridge.o) continue; // Brücke wird unten eigens gezeichnet
        const dir = s.up ? -1 : 1;
        const front = lyLocal > 90;
        const back = lyLocal < 45;
        const inward = (front && s.up) || (back && !s.up);
        const ly = cy + dir * ((inward ? SUB_LEN_IN : SUB_LEN) + 9);
        let text = 'H';
        let atoms: number[] = [];
        if (s.atom !== 'H') {
          const at = s.atom;
          atoms = [at];
          const el = p.atoms[at].el;
          if (el === 'O') text = chem.atoms[at].h ? 'OH' : 'O';
          else if (el === 'C') {
            // CH2OH-Seitenkette
            const sub = nbs(at).filter((j) => j !== c);
            if (sub.length === 1 && p.atoms[sub[0]].el === 'O' && chem.atoms[sub[0]].h === 1 && chem.atoms[at].h === 2) {
              text = 'CH2OH';
              atoms = [at, sub[0]];
            } else throw new Error(`Haworth: Substituent an C ${c} nicht unterstützt`);
          } else throw new Error(`Haworth: Substituent ${el} nicht unterstützt`);
        }
        // links: H vorne (HO, HOCH2), damit der Strich am O bzw. C endet.
        // Zeigt eine OH-Gruppe ins Ringinnere, steht das H zur Ringmitte hin (weg von den Keilen).
        const centreX = GEOM[r.n].draw.reduce((sum, q) => sum + q[0], 0) / r.n;
        const hLeft = inward && text === 'OH' ? lx > centreX : lx < 80;
        if (hLeft && text !== 'H') text = text === 'OH' ? 'HO' : text === 'CH2OH' ? 'HOCH2' : text;
        const segs = textSegs(text);
        const w = segsWidth(segs);
        // Anker = Mitte des Atoms, an dem der Strich endet (O bei HO/OH, C bei CH2OH/HOCH2)
        const anchorChar =
          text === 'HO' ? w - segWidth({ t: 'O', k: 'n' }) / 2 : text === 'HOCH2' ? segWidth({ t: 'HO', k: 'n' }) + segWidth({ t: 'C', k: 'n' }) / 2 : segWidth({ t: text[0], k: 'n' }) / 2;
        const node = mk(atoms, segs, anchorChar, cx, ly);
        lines += `<line x1="${cx}" y1="${f(cy + dir * 3)}" x2="${cx}" y2="${f(ly - dir * 9)}" stroke-width="1.5"/>`;
        if (atoms.length) edges.push([nodeOf[c], node.id]);
      }
    }
  }

  // Sauerstoffbrücke: senkrechter Strich an beiden C-Atomen, O in der Mitte dazwischen
  let bridgePath: P[] | null = null;
  if (bridge) {
    const b = bridge;
    const stubEnd = (c: number): P => {
      const r = ringInfoOf.get(c)!;
      const up = r.subsOf.get(c)!.find((s) => s.atom === b.o)!.up;
      const [x, y] = drawOf(c);
      return [x, y + (up ? -1 : 1) * BRIDGE_STUB];
    };
    const ca = drawOf(b.donor);
    const cb = drawOf(b.acceptor);
    const ea = stubEnd(b.donor);
    const eb = stubEnd(b.acceptor);
    const o: P = [(ea[0] + eb[0]) / 2, (ea[1] + eb[1]) / 2];
    const segs = textSegs('O');
    const on = mk([b.o], segs, segWidth(segs[0]) / 2, o[0], o[1]);
    edges.push([nodeOf[b.donor], on.id], [on.id, nodeOf[b.acceptor]]);
    const stub = (c: P, e: P) => `<line x1="${f(c[0])}" y1="${f(c[1] + Math.sign(e[1] - c[1]) * 3)}" x2="${f(e[0])}" y2="${f(e[1])}" stroke-width="1.5"/>`;
    lines += stub(ca, ea) + stub(cb, eb);
    lines += bondSvg(ea, clipTo(o, ea, 8), 1) + bondSvg(clipTo(o, eb, 8), eb, 1);
    bridgePath = [ca, ea, o, eb, cb];
  }

  let labels = '';
  for (const nd of nodes) {
    if (!nd.segs) continue;
    let state = 0;
    const spans = nd.segs
      .map((s) => {
        const target = s.k === 'sub' ? 0.24 * FS : 0;
        const dy = target - state;
        state = target;
        return `<tspan${dy ? ` dy="${f(dy)}"` : ''}${s.k === 'sub' ? ` font-size="${f(FS * 0.72)}"` : ''}>${s.t}</tspan>`;
      })
      .join('');
    labels += `<text x="${f(nd.x - nd.ax)}" y="${f(nd.y + 0.36 * FS)}">${spans}</text>`;
  }
  // Ausmaße
  const xs = nodes.flatMap((nd) => (nd.segs ? [nd.x - nd.ax, nd.x - nd.ax + nd.w] : [nd.x, nd.x]));
  const ys = nodes.flatMap((nd) => [nd.y - 9, nd.y + 10]);
  const pad = 6;
  const minX = Math.min(...xs) - pad;
  const minY = Math.min(...ys) - pad;
  const width = Math.ceil(Math.max(...xs) + pad - minX);
  const height = Math.ceil(Math.max(...ys) + pad - minY);
  for (const nd of nodes) {
    nd.x -= minX;
    nd.y -= minY;
  }
  const body = `<g transform="translate(${f(-minX)} ${f(-minY)})"><g class="mol-bonds" fill="none" stroke="currentColor" stroke-linecap="round">${lines}</g><g class="mol-labels" fill="currentColor" stroke="none">${labels}</g></g>`;

  // Gruppen: Ring-Sauerstoff, anomere OH-Gruppe, OH-Gruppen, CH2OH, glykosidische Bindung
  const groups: FoundGroup[] = [];
  for (const nd of nodes) {
    if (!nd.segs || !nd.atoms.length) continue;
    const t = nd.segs.map((s) => s.t).join('');
    const at = nd.atoms[0];
    const r = infos.find((ri) => ri.order.some((c) => ri.subsOf.get(c)?.some((s) => s.atom === at)));
    const parentC = r?.order.find((c) => r.subsOf.get(c)?.some((s) => s.atom === at));
    if (bridge && at === bridge.o)
      groups.push({
        type: 'glycosidic',
        atoms: [at],
        term: 'glycosidic-bond',
        de: 'glykosidische Bindung',
        en: 'glycosidic bond',
        hl: [bridgePath!.map(([x, y]) => [x - minX, y - minY] as P)],
      });
    else if (isRingO(at)) groups.push({ type: 'ring-oxygen', atoms: [at], term: 'cyclic-hemiacetal', de: 'Ring-Sauerstoff (Ringschluss als Halbacetal)', en: 'ring oxygen (ring closure as a hemiacetal)' });
    else if ((t === 'OH' || t === 'HO') && r && parentC === r.anomeric)
      groups.push({ type: 'anomeric-hydroxyl', atoms: nd.atoms, term: 'anomer', de: 'OH-Gruppe am anomeren C-Atom', en: 'hydroxyl group at the anomeric carbon' });
    else if (t === 'OH' || t === 'HO') groups.push({ type: 'hydroxyl', atoms: nd.atoms, term: 'hydroxyl-group', de: 'Hydroxylgruppe', en: 'hydroxyl group' });
    else if (t.includes('CH2OH') || t.includes('HOCH2'))
      groups.push({ type: 'hydroxymethyl', atoms: nd.atoms, term: 'primary-alcohol', de: 'CH₂OH-Gruppe (primäre Alkoholgruppe)', en: 'CH₂OH group (primary alcohol group)' });
  }

  // Beschreibung für Screenreader: Lage der Substituenten, ohne Namen
  const subText = (s: Sub) => (s.atom === 'H' ? 'H' : bridge && s.atom === bridge.o ? 'O-Brücke' : nodes[nodeOf[s.atom]]?.segs?.map((x) => x.t).join('') ?? '?');
  const ringDesc = (r: RingInfo) => {
    const posName = r.n === 6 ? ['', 'rechts (anomeres C)', 'vorne rechts', 'vorne links', 'links', 'hinten links'] : ['', 'rechts (anomeres C)', 'vorne rechts', 'vorne links', 'links'];
    return (
      `${r.n === 6 ? 'Sechsring' : 'Fünfring'} mit Ring-Sauerstoff hinten. ` +
      r.order
        .slice(1)
        .map((c, i) => {
          const ss = r.subsOf.get(c)!;
          return `${posName[i + 1]}: oben ${subText(ss.find((s) => s.up)!)}, unten ${subText(ss.find((s) => !s.up)!)}`;
        })
        .join('; ')
    );
  };
  const desc =
    infos.length === 1
      ? `Haworth-Projektion: ${ringDesc(infos[0])}`
      : `Haworth-Projektion zweier Ringe, verbunden über eine O-Brücke vom anomeren C des linken Rings zum linken C-Atom des rechten Rings. Linker Ring: ${ringDesc(infos[0])}. Rechter Ring: ${ringDesc(infos[1])}`;
  return { width, height, body, nodes, nodeOf, edges, groups, desc };
}

function clipTo(q: P, r: P, d: number): P {
  if (!d) return q;
  const dx = r[0] - q[0];
  const dy = r[1] - q[1];
  const l = Math.hypot(dx, dy);
  return [q[0] + (dx / l) * d, q[1] + (dy / l) * d];
}
