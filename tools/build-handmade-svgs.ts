/**
 * Handgebaute Strukturbilder im Stil der Mustertests (Reaktionsschema, Halbstrukturformel,
 * Haworth-Projektion). Schreibt public/data/molecules/<id>.svg.
 *
 *   npx tsx tools/build-handmade-svgs.ts
 *
 * Alle Linien und Texte nutzen currentColor, damit die Bilder die Textfarbe der Seite übernehmen.
 * Antippbare Teilbereiche (data-fg) kommen in Phase d hinzu.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const OUT = join(new URL('..', import.meta.url).pathname, 'public/data/molecules');
const FONT = 15;

type P = [number, number];

const f = (n: number) => +n.toFixed(1);

/** Text mit tiefgestellten Ziffern nach Elementsymbolen/Klammern (CH2CH=CH2 → CH₂CH=CH₂). */
function label(x: number, y: number, text: string, anchor: 'start' | 'middle' | 'end' = 'start', size = FONT): string {
  const parts: { t: string; sub: boolean }[] = [];
  let prevSub = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    // Ziffer direkt nach Buchstabe/Klammer – oder Fortsetzung einer tiefgestellten Ziffernfolge
    const isSub: boolean = /\d/.test(c) && i > 0 && (/[A-Za-z)]/.test(text[i - 1]) || (prevSub && /\d/.test(text[i - 1])));
    prevSub = isSub;
    if (parts.length && parts[parts.length - 1].sub === isSub) parts[parts.length - 1].t += c;
    else parts.push({ t: c, sub: isSub });
  }
  const shift = f(size * 0.32);
  let state = 0;
  const spans = parts
    .map((p) => {
      const target = p.sub ? shift : 0;
      const dy = target - state;
      state = target;
      const fs = p.sub ? ` font-size="${f(size * 0.72)}"` : '';
      return `<tspan${dy ? ` dy="${f(dy)}"` : ''}${fs}>${p.t.replace(/&/g, '&amp;').replace(/-/g, '\u2009–\u2009')}</tspan>`;
    })
    .join('');
  return `<text x="${f(x)}" y="${f(y)}" text-anchor="${anchor}" dominant-baseline="central" font-size="${size}">${spans}</text>`;
}

const line = (a: P, b: P, w = 1.6) =>
  `<line x1="${f(a[0])}" y1="${f(a[1])}" x2="${f(b[0])}" y2="${f(b[1])}" stroke-width="${w}"/>`;

/** Benzolring/Cyclohexadien, Spitze oben. double = Kanten-Indizes mit innerer Doppelbindungslinie. */
function ring(cx: number, cy: number, r: number, double = [1, 3, 5]): { svg: string; v: P[] } {
  const v: P[] = Array.from({ length: 6 }, (_, i) => {
    const a = ((-90 + 60 * i) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  let svg = `<polygon points="${v.map((p) => p.map(f).join(',')).join(' ')}" fill="none" stroke-width="1.6"/>`;
  for (const e of double) {
    const a = v[e];
    const b = v[(e + 1) % 6];
    const inA: P = [a[0] + (cx - a[0]) * 0.2, a[1] + (cy - a[1]) * 0.2];
    const inB: P = [b[0] + (cx - b[0]) * 0.2, b[1] + (cy - b[1]) * 0.2];
    const sA: P = [inA[0] + (inB[0] - inA[0]) * 0.12, inA[1] + (inB[1] - inA[1]) * 0.12];
    const sB: P = [inB[0] + (inA[0] - inB[0]) * 0.12, inB[1] + (inA[1] - inB[1]) * 0.12];
    svg += line(sA, sB, 1.4);
  }
  return { svg, v };
}

function svgDoc(id: string, w: number, h: number, title: string, body: string): [string, string] {
  return [
    id,
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${title}" font-family="Inter, system-ui, sans-serif" fill="currentColor" stroke="currentColor" stroke-linecap="round">
<title>${title}</title>
${body}
</svg>
`,
  ];
}

/** Benzolderivat mit Seitenkette oben; extras = Substituenten an Ringecken (für die Ring-Addukte). */
function phenyl(cx: number, cy: number, chain: string, opts: { double?: number[]; extras?: { at: number; text: string }[] } = {}) {
  const r = 22;
  const { svg, v } = ring(cx, cy, r, opts.double);
  const top = v[0];
  let out = svg + line(top, [top[0], top[1] - 14]) + label(top[0] - 5.5, top[1] - 24, chain);
  for (const ex of opts.extras ?? []) {
    const p = v[ex.at];
    const dir: P = [(p[0] - cx) / r, (p[1] - cy) / r];
    const end: P = [p[0] + dir[0] * 12, p[1] + dir[1] * 12];
    out += line(p, end) + label(end[0] + 3, end[1] + dir[1] * 6, ex.text);
  }
  return out;
}

const files: [string, string][] = [];

// ── Chemie Mustertest 1, A27: Allylbenzol + HCl → ? ─────────────────────────────
files.push(
  svgDoc(
    'scheme-t1-a27',
    300,
    110,
    'Reaktionsschema: Allylbenzol (C6H5–CH2–CH=CH2) plus HCl, Reaktionspfeil',
    phenyl(40, 72, 'CH2CH=CH2') +
      label(118, 72, '+', 'middle', 18) +
      label(136, 72, 'HCl') +
      line([186, 72], [236, 72]) +
      `<polygon points="244,72 233,67 233,77" stroke="none"/>`,
  ),
);
files.push(
  svgDoc(
    'a27-1-chloro-3-phenylpropane',
    150,
    110,
    'C6H5–CH2–CH2–CH2Cl (Chlor am endständigen Kohlenstoff)',
    phenyl(40, 72, 'CH2CH2-CH2Cl'),
  ),
);
files.push(
  svgDoc(
    'a27-ring-adduct-1',
    150,
    110,
    'Ring mit addiertem HCl: H an der oberen rechten, Cl an der unteren rechten Ringecke; Seitenkette CH2–CH=CH2 unverändert',
    phenyl(40, 72, 'CH2CH=CH2', { double: [3, 5], extras: [{ at: 1, text: 'H' }, { at: 2, text: 'Cl' }] }),
  ),
);
files.push(
  svgDoc(
    'a27-ring-adduct-2',
    150,
    110,
    'Ring mit addiertem HCl: Cl an der oberen rechten, H an der unteren rechten Ringecke; Seitenkette CH2–CH=CH2 unverändert',
    phenyl(40, 72, 'CH2CH=CH2', { double: [3, 5], extras: [{ at: 1, text: 'Cl' }, { at: 2, text: 'H' }] }),
  ),
);
files.push(
  svgDoc(
    'a27-2-chloro-1-phenylpropane',
    150,
    110,
    'C6H5–CH2–CHCl–CH3 (Chlor am mittleren Kohlenstoff)',
    phenyl(40, 72, 'CH2CHCl-CH3'),
  ),
);

// ── Chemie Mustertest 1, A32: CH3–CH(Br)–CH2–CH(CH3)–CH2–CH(OH)–CH3 ─────────────
{
  const groups = ['CH3', 'CH', 'CH2', 'CH', 'CH2', 'CH', 'CH3'];
  // geschätzte Breiten in Inter 15 px (C ≈ 10.6, H ≈ 11.2, tiefgestellte Ziffer ≈ 6.9)
  const width = (g: string) => (g.length === 2 ? 22 : 29);
  const bond = 14;
  const y = 58;
  let x = 14;
  let body = '';
  const cAt: number[] = [];
  groups.forEach((g, i) => {
    body += label(x, y, g);
    cAt.push(x + 5.3); // Mitte des C
    x += width(g);
    if (i < groups.length - 1) {
      body += line([x + 2, y], [x + bond - 2, y]);
      x += bond;
    }
  });
  const up = (i: number, t: string) => line([cAt[i], y - 10], [cAt[i], y - 26]) + label(cAt[i] - 5.3, y - 36, t);
  const down = (i: number, t: string) => line([cAt[i], y + 10], [cAt[i], y + 26]) + label(cAt[i] - 5.3, y + 36, t);
  body += up(3, 'CH3') + down(1, 'Br') + down(5, 'OH');
  files.push(
    svgDoc(
      't1-a32-6-bromo-4-methylheptan-2-ol',
      Math.ceil(x + 12),
      104,
      'Halbstrukturformel: CH3–CH(Br)–CH2–CH(CH3)–CH2–CH(OH)–CH3',
      body,
    ),
  );
}

// ── Chemie Mustertest 1, A39: Haworth-Projektion β-2-Desoxy-D-ribose ────────────
{
  const O: P = [118, 44];
  const C1: P = [172, 66];
  const C2: P = [150, 108];
  const C3: P = [86, 108];
  const C4: P = [64, 66];
  const wedge = (back: P, front: P) => {
    // Trapez: hinten schmal, vorne breit (perspektivische Vorderkante)
    const dx = front[0] - back[0];
    const dy = front[1] - back[1];
    const len = Math.hypot(dx, dy);
    const nx = -dy / len;
    const ny = dx / len;
    const wb = 0.9;
    const wf = 3.2;
    const pts: P[] = [
      [back[0] + nx * wb, back[1] + ny * wb],
      [front[0] + nx * wf, front[1] + ny * wf],
      [front[0] - nx * wf, front[1] - ny * wf],
      [back[0] - nx * wb, back[1] - ny * wb],
    ];
    return `<polygon points="${pts.map((p) => p.map(f).join(',')).join(' ')}" stroke="none"/>`;
  };
  let body = '';
  body += line(C4, [O[0] - 8, O[1] + 3]) + line([O[0] + 8, O[1] + 3], C1);
  body += wedge(C4, C3) + wedge(C1, C2);
  body += `<line x1="${C3[0]}" y1="${C3[1]}" x2="${C2[0]}" y2="${C2[1]}" stroke-width="6.4" stroke-linecap="butt"/>`;
  body += label(O[0], O[1], 'O', 'middle');
  const sub = (c: P, dy: number, text: string, anchor: 'start' | 'middle' | 'end' = 'middle', dx = 0) =>
    line([c[0], c[1] + Math.sign(dy) * 4], [c[0], c[1] + dy]) + label(c[0] + dx, c[1] + dy + Math.sign(dy) * 10, text, anchor);
  // C4: CH2OH oben (Bindung trifft das C von CH2), H unten
  body += line([C4[0], C4[1] - 4], [C4[0], C4[1] - 26]) + label(C4[0] + 23, C4[1] - 36, 'HOCH2', 'end');
  body += sub(C4, 20, 'H', 'middle', -6);
  // C1: OH oben (β), H unten
  body += sub(C1, -26, 'OH', 'start', -5.5);
  body += sub(C1, 20, 'H');
  // C3: H oben, OH unten
  body += sub(C3, -18, 'H', 'middle', 5) + sub(C3, 20, 'OH');
  // C2: H oben, H unten (2-Desoxy)
  body += sub(C2, -18, 'H') + sub(C2, 20, 'H');
  files.push(
    svgDoc(
      'haworth-2-deoxy-beta-d-ribose',
      230,
      160,
      'Haworth-Projektion eines Fünfrings mit Ring-O; C4 trägt oben CH2OH, C1 trägt oben OH, C2 trägt zwei H, C3 trägt unten OH',
      body,
    ),
  );
}

mkdirSync(OUT, { recursive: true });
for (const [id, svg] of files) writeFileSync(join(OUT, `${id}.svg`), svg);
console.log(`${files.length} handgebaute SVGs geschrieben → public/data/molecules/`);
