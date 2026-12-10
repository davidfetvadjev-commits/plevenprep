/**
 * Baut alle Strukturformeln aus data-src/molecules/*.json:
 *   public/data/molecules/<id>.svg   (Zeichnung mit antippbaren Gruppen)
 *   public/data/molecules/index.json (Name, Stoffklasse, Summenformel, Gruppen)
 *
 *   npm run build:molecules
 *
 * Jede Formel wird mit RDKit geprüft (lesbares SMILES, Summenformel, optional Vergleich mit
 * einer Referenz). Die Zeichnung im Stil der Prüfung (Halbstrukturformel, Ringe, Fischer,
 * Haworth) erzeugt tools/molecules/*.
 */
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { analyze, initChem } from './molecules/chem';
import { describe, drawCondensed, FS, segsWidth, type Seg } from './molecules/draw';
import { findGroups, groupsSvg, type FoundGroup } from './molecules/groups';
import { drawHaworth } from './molecules/haworth';
import { parseSmiles } from './molecules/smiles';

const ROOT = new URL('..', import.meta.url).pathname;
// --src/--out nur für Experimente (Standard: Projektordner)
const arg = (name: string) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const SRC = arg('--src') ?? join(ROOT, 'data-src/molecules');
const OUT = arg('--out') ?? join(ROOT, 'public/data/molecules');

const Text = z.object({ de: z.string().min(1), en: z.string().min(1) }).strict();
const Group = z.object({ type: z.string(), atoms: z.array(z.number().int().min(0)).min(1), term: z.string(), de: z.string(), en: z.string() }).strict();
const Layout = z
  .object({
    dir: z.enum(['h', 'v']).optional(),
    sides: z.record(z.enum(['up', 'down', 'left', 'right'])).optional(),
    collapse: z.union([z.boolean(), z.array(z.enum(['COOH', 'CHO', 'CH2OH', 'CO', 'COO', 'CONH2', 'CN']))]).optional(),
    fischer: z.boolean().optional(),
  })
  .strict();
const MolSpec = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    smiles: z.string().min(1),
    name: Text,
    class: Text,
    chapter: z.string().regex(/^(C|O)\d\d$/),
    style: z.enum(['condensed', 'haworth']).default('condensed'),
    layout: Layout.optional(),
    groups: z.object({ add: z.array(Group).optional(), skip: z.array(z.string()).optional() }).strict().optional(),
    /** Referenz-SMILES (z. B. aus PubChem): muss dasselbe Molekül samt Stereo beschreiben */
    ref: z.string().optional(),
    /** erwartete Summenformel (Hill) */
    formula: z.string().optional(),
    /** erwartete CIP-Bezeichnungen der Stereozentren in SMILES-Reihenfolge, z. B. "RSRR" (unabhängige Prüfung der @/@@) */
    cip: z.string().regex(/^[RS?]+$/).optional(),
  })
  .strict();
const SchemeSpec = z
  .object({
    id: z.string().regex(/^[a-z0-9-]+$/),
    scheme: z.array(z.union([z.object({ mol: z.string() }).strict(), z.object({ text: z.string() }).strict(), z.object({ arrow: z.enum(['->', '<=>']) }).strict()])).min(2),
    alt: z.string().min(10),
  })
  .strict();
type MolSpec = z.infer<typeof MolSpec>;

const f = (n: number) => +n.toFixed(1);
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

interface Built {
  id: string;
  width: number;
  height: number;
  /** Zeichnung + Gruppen ohne äußeres <svg> */
  inner: string;
  desc: string;
  groups: FoundGroup[];
}

function buildMolecule(spec: MolSpec): { built: Built; info: Record<string, unknown> } {
  const chem = analyze(spec.smiles);
  if (spec.formula && spec.formula !== chem.formula) throw new Error(`Summenformel ${chem.formula} ≠ erwartet ${spec.formula}`);
  if (spec.ref) {
    const ref = analyze(spec.ref);
    if (ref.canonical !== chem.canonical) throw new Error(`Weicht von der Referenz ab:\n  ${chem.canonical}\n  ${ref.canonical}`);
  }
  if (spec.cip !== undefined) {
    const got = chem.cip.join('');
    if (got !== spec.cip) throw new Error(`CIP ${got || '–'} ≠ erwartet ${spec.cip}`);
  }
  const p = parseSmiles(spec.smiles);
  let inner: string;
  let width: number;
  let height: number;
  let groups: FoundGroup[];
  let desc: string;
  if (spec.style === 'haworth') {
    const h = drawHaworth(p, chem);
    groups = [...h.groups, ...(spec.groups?.add ?? [])];
    inner = `<g class="fgs">${groupsSvg(groups, h.nodes, h.nodeOf, h.edges)}</g><g class="mol-draw" pointer-events="none">${h.body}</g>`;
    ({ width, height } = h);
    desc = h.desc;
  } else {
    const d = drawCondensed(p, chem, spec.layout ?? {});
    groups = findGroups(chem, spec.groups ?? {});
    inner = `<g class="fgs">${groupsSvg(groups, d.nodes, d.ctx.nodeOf, d.edges)}</g><g class="mol-draw" pointer-events="none">${d.body}</g>`;
    ({ width, height } = d);
    desc = describe(d);
  }
  const counts = new Map<string, { type: string; term: string; de: string; en: string; count: number }>();
  for (const g of groups) {
    const k = `${g.type}|${g.term}`;
    const c = counts.get(k);
    if (c) c.count++;
    else counts.set(k, { type: g.type, term: g.term, de: g.de, en: g.en, count: 1 });
  }
  return {
    built: { id: spec.id, width, height, inner, desc, groups },
    info: {
      kind: 'molecule',
      name: spec.name,
      class: spec.class,
      chapter: spec.chapter,
      formula: chem.formula,
      smiles: chem.canonical,
      stereocentres: chem.stereo.filter((i) => chem.atoms[i].el === 'C').length,
      groups: [...counts.values()],
      desc,
    },
  };
}

function svgDoc(b: Built, attrs: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${b.width} ${b.height}" width="${b.width}" height="${b.height}" class="mol" ${attrs} role="img" aria-label="${esc(b.desc)}" font-family="Inter, system-ui, sans-serif" font-size="${FS}" font-weight="500">${b.inner}</svg>\n`;
}

/** Reaktionsschema: Moleküle, Text (+, HCl) und Pfeile nebeneinander, mittig ausgerichtet. */
function buildScheme(spec: z.infer<typeof SchemeSpec>, mols: Map<string, Built>): Built {
  const parts: { w: number; h: number; svg: (x: number, cy: number) => string }[] = [];
  for (const part of spec.scheme) {
    if ('mol' in part) {
      const m = mols.get(part.mol);
      if (!m) throw new Error(`Schema ${spec.id}: Molekül ${part.mol} fehlt`);
      // Gruppen-IDs eindeutig machen
      const inner = m.inner.replace(/data-fg-id="/g, `data-fg-id="${part.mol}-`);
      parts.push({ w: m.width, h: m.height, svg: (x, cy) => `<g class="mol-part" data-mol-info="${part.mol}" transform="translate(${f(x)} ${f(cy - m.height / 2)})">${inner}</g>` });
    } else if ('text' in part) {
      const segs: Seg[] = [];
      for (let i = 0; i < part.text.length; i++) {
        const c = part.text[i];
        const k: Seg['k'] = /\d/.test(c) && i > 0 && /[A-Za-z)]/.test(part.text[i - 1]) ? 'sub' : 'n';
        if (segs.length && segs[segs.length - 1].k === k) segs[segs.length - 1].t += c;
        else segs.push({ t: c, k });
      }
      const w = segsWidth(segs) + 12;
      parts.push({
        w,
        h: 20,
        svg: (x, cy) => {
          let state = 0;
          const spans = segs
            .map((s) => {
              const t = s.k === 'sub' ? 0.24 * FS : 0;
              const dy = t - state;
              state = t;
              return `<tspan${dy ? ` dy="${f(dy)}"` : ''}${s.k === 'sub' ? ` font-size="${f(FS * 0.72)}"` : ''}>${esc(s.t)}</tspan>`;
            })
            .join('');
          return `<text x="${f(x + 6)}" y="${f(cy + 0.36 * FS)}" fill="currentColor" pointer-events="none">${spans}</text>`;
        },
      });
    } else {
      const w = 56;
      parts.push({
        w,
        h: 16,
        svg: (x, cy) => {
          const x0 = x + 6;
          const x1 = x + w - 6;
          if (part.arrow === '->')
            return `<g pointer-events="none"><line x1="${f(x0)}" y1="${f(cy)}" x2="${f(x1 - 6)}" y2="${f(cy)}" stroke="currentColor" stroke-width="1.5"/><polygon points="${f(x1)},${f(cy)} ${f(x1 - 10)},${f(cy - 4.5)} ${f(x1 - 10)},${f(cy + 4.5)}" fill="currentColor"/></g>`;
          return `<g pointer-events="none" stroke="currentColor" stroke-width="1.4" fill="none"><path d="M${f(x0)} ${f(cy - 2.5)}H${f(x1)}l-6 -4"/><path d="M${f(x1)} ${f(cy + 2.5)}H${f(x0)}l6 4"/></g>`;
        },
      });
    }
  }
  const height = Math.max(...parts.map((p) => p.h));
  const cy = height / 2;
  let x = 0;
  let inner = '';
  for (const p of parts) {
    inner += p.svg(x, cy);
    x += p.w;
  }
  return { id: spec.id, width: Math.ceil(x), height: Math.ceil(height), inner, desc: spec.alt, groups: [] };
}

await initChem();
const specs: MolSpec[] = [];
const schemes: z.infer<typeof SchemeSpec>[] = [];
/** Moleküle aus den Mustertests: nicht in der Übersicht und nicht als Glossar-Beispiel (sonst Lösungshinweis) */
const examIds = new Set<string>();
for (const file of readdirSync(SRC).filter((x) => x.endsWith('.json')).sort()) {
  const list = JSON.parse(readFileSync(join(SRC, file), 'utf8')) as unknown[];
  for (const raw of list) {
    const r = raw as { scheme?: unknown };
    if (r.scheme) schemes.push(SchemeSpec.parse(raw));
    else {
      const parsed = MolSpec.safeParse(raw);
      if (!parsed.success) throw new Error(`${file}: ${JSON.stringify((raw as { id?: string }).id)}: ${parsed.error.message}`);
      specs.push(parsed.data);
      if (file === 'originals.json') examIds.add(parsed.data.id);
    }
  }
}
const ids = [...specs.map((s) => s.id), ...schemes.map((s) => s.id)];
const dup = ids.filter((id, i) => ids.indexOf(id) !== i);
if (dup.length) throw new Error(`Doppelte Molekül-IDs: ${dup.join(', ')}`);

rmSync(OUT, { recursive: true, force: true });
mkdirSync(OUT, { recursive: true });
const index: Record<string, unknown> = {};
const built = new Map<string, Built>();
const errors: string[] = [];
for (const spec of specs) {
  try {
    const { built: b, info } = buildMolecule(spec);
    built.set(spec.id, b);
    index[spec.id] = examIds.has(spec.id) ? { ...info, exam: true } : info;
    writeFileSync(join(OUT, `${spec.id}.svg`), svgDoc(b, `data-mol-info="${spec.id}"`));
  } catch (e) {
    errors.push(`${spec.id}: ${(e as Error).message}`);
  }
}
for (const sc of schemes) {
  try {
    const b = buildScheme(sc, built);
    index[sc.id] = { kind: 'scheme', parts: sc.scheme.filter((p) => 'mol' in p).map((p) => (p as { mol: string }).mol), desc: sc.alt };
    writeFileSync(join(OUT, `${sc.id}.svg`), svgDoc(b, 'data-scheme="1"'));
  } catch (e) {
    errors.push(`${sc.id}: ${(e as Error).message}`);
  }
}
if (errors.length) {
  console.error(`✗ ${errors.length} Fehler:\n  ` + errors.join('\n  '));
  process.exit(1);
}
writeFileSync(join(OUT, 'index.json'), JSON.stringify(index, null, 1) + '\n');
console.log(`molecules: ${specs.length} Moleküle, ${schemes.length} Schemata → ${OUT.replace(ROOT, '')}`);
