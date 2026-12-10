import { describe, expect, it } from 'vitest';
import { renderFormula } from '../../src/core/formula';
import { plainText, renderMarkup, termIds } from '../../src/core/markup';

const inner = (s: string) => renderFormula(s).replace(/^<span class="formula">|<\/span>$/g, '');
/** Gleichungen: Terme einzeln (Umbruch nur zwischen den Termen) */
const terms = (s: string) => {
  const h = renderFormula(s);
  expect(h.startsWith('<span class="formula is-multi">')).toBe(true);
  return [...h.matchAll(/<span class="ft">(.*?)<\/span>(?= |<\/span>$)/g)].map((m) => m[1]);
};

describe('renderFormula', () => {
  it('stellt Indizes nach Elementen tief, Koeffizienten nicht', () => {
    expect(inner('H2SO4')).toBe('H<sub>2</sub>SO<sub>4</sub>');
    expect(terms('2H2 + O2 -> 2H2O')).toEqual(['2H<sub>2</sub>', '+', 'O<sub>2</sub>', '→', '2H<sub>2</sub>O']);
  });
  it('setzt Ladungen hoch', () => {
    expect(inner('Fe^3+')).toBe('Fe<sup>3+</sup>');
    expect(inner('SO4^2-')).toBe('SO<sub>4</sub><sup>2−</sup>');
    expect(inner('OH^-')).toBe('OH<sup>−</sup>');
  });
  it('kennt Klammern, Zustände, Gleichgewichtspfeil und Isotope', () => {
    expect(inner('(CH3)2CHOH')).toBe('(CH<sub>3</sub>)<sub>2</sub>CHOH');
    expect(terms('CO2(g) <=> CO(g)')).toEqual(['CO<sub>2</sub><sub>(g)</sub>', '⇄', 'CO<sub>(g)</sub>']);
    expect(inner('^{35}_{17}Cl')).toContain('<span class="iso"><sup>35</sup><sub>17</sub></span>Cl');
    expect(inner('sp^{3}')).toBe('sp<sup>3</sup>');
  });
  it('wandelt Bindungsstriche um', () => {
    expect(inner('CH3-CH2-OH')).toBe('CH<sub>3</sub>–CH<sub>2</sub>–OH');
  });
});

describe('Markup', () => {
  it('rendert Glossarbegriffe als fokussierbare Schaltflächen', () => {
    const h = renderMarkup('The [[golgi-apparatus|Golgi apparatus]] packs $H2O$.');
    expect(h).toContain('<span class="term" role="button" tabindex="0" data-term="golgi-apparatus"');
    expect(h).toContain('H<sub>2</sub>O');
  });
  it('escaped HTML im Text', () => {
    expect(renderMarkup('a <b> & c')).toBe('a &lt;b&gt; &amp; c');
  });
  it('liefert Klartext und Begriffs-IDs', () => {
    const t = 'Use [[osmosis]] and [[atp|ATP]] with $CO2$';
    expect(plainText(t)).toBe('Use osmosis and ATP with CO2');
    expect(termIds(t)).toEqual(['osmosis', 'atp']);
  });
});
