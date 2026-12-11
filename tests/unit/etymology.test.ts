import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { renderEtymology } from '../../src/core/etymology';
import type { GlossaryEntry } from '../../src/core/types';

const glossary = JSON.parse(readFileSync(new URL('../../public/data/glossary.json', import.meta.url), 'utf8')) as GlossaryEntry[];
const byId = new Map(glossary.map((g) => [g.id, g]));
const text = (html: string) => html.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();

describe('Wortherkunft', () => {
  it('Zusammensetzung im Wikipedia-Stil, Sprache nur einmal genannt', () => {
    expect(text(renderEtymology(byId.get('homeostasis')!.etym!, 'de'))).toBe('(griech. ὅμοιος hómoios ‚gleich, ähnlich‘ + στάσις stásis ‚Stehen, Stillstand‘)');
    expect(text(renderEtymology(byId.get('homeostasis')!.etym!, 'en'))).toBe('(Greek ὅμοιος hómoios ‘similar’ + στάσις stásis ‘standing still’)');
  });
  it('Ableitung mit „von“ und Sprachwechsel', () => {
    expect(text(renderEtymology(byId.get('tissue')!.etym!, 'de'))).toBe('(franz. tissu ‚gewebt, Gewebe‘, von lat. texere ‚weben‘)');
  });
  it('Hinweis ohne Wortteile (Namensgeber)', () => {
    expect(text(renderEtymology(byId.get('le-chatelier-principle')!.etym!, 'de'))).toMatch(/^Benannt nach dem französischen Chemiker Henry Le Chatelier/);
  });
  it('die meisten Begriffe haben eine Herkunft; griechische Wörter haben eine Umschrift', () => {
    expect(glossary.filter((g) => g.etym).length).toBeGreaterThan(300);
    for (const g of glossary) for (const p of g.etym?.parts ?? []) if (p.lang === 'grc') expect(p.tr, g.id).toBeTruthy();
  });
});
