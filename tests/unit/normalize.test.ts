import { describe, expect, it } from 'vitest';
import { compact, keywordFraction, matchesAccepted, normalize, scoreShort } from '../../src/core/normalize';
import type { Question } from '../../src/core/types';

describe('normalize', () => {
  it('vereinheitlicht Groß-/Kleinschreibung, Leerzeichen, Artikel und Indizes', () => {
    expect(normalize('  The   Golgi Apparatus. ')).toBe('golgi apparatus');
    expect(normalize('H₂O')).toBe('h2o');
    expect(compact('CH3 - CH2 - CHO')).toBe(compact('CH₃CH₂CHO'));
  });
});

describe('matchesAccepted', () => {
  const acc = ['mitochondria', 'mitochondrion'];
  it('akzeptiert Synonyme, Plural und kleine Tippfehler', () => {
    expect(matchesAccepted('Mitochondria', acc)).toBe(true);
    expect(matchesAccepted('mitochondira', acc)).toBe(true);
    expect(matchesAccepted('in the mitochondria', acc)).toBe(true);
    expect(matchesAccepted('ribosome', acc)).toBe(false);
  });
  it('ist bei Formeln exakt (keine Tippfehler-Toleranz)', () => {
    expect(matchesAccepted('H2O', ['H2O'])).toBe(true);
    expect(matchesAccepted('H₂O', ['H2O'])).toBe(true);
    expect(matchesAccepted('H2O2', ['H2O'])).toBe(false);
  });
});

describe('keywordFraction', () => {
  const alleles = [['IA', 'Iᴬ'], ['IB', 'Iᴮ'], ['i', 'I0']];
  it('vergibt Teilpunkte pro gefundener Gruppe', () => {
    expect(keywordFraction('IA, IB and i', alleles)).toBe(1);
    expect(keywordFraction('Iᴬ Iᴮ', alleles)).toBeCloseTo(2 / 3);
  });
  it('findet Ein-Buchstaben-Schlüssel nicht als Teil anderer Wörter', () => {
    expect(keywordFraction('IA IB', alleles)).toBeCloseTo(2 / 3);
  });
});

describe('scoreShort', () => {
  const q = {
    short: { mode: 'auto', fields: [{ label: 'red', accept: ['CH4', 'methane'] }, { label: 'ox', accept: ['Cl2', 'chlorine'] }], sample: '' },
  } as unknown as Question;
  it('bewertet mehrere Felder: alle richtig 1, teilweise ½, nichts 0', () => {
    expect(scoreShort(q, ['CH₄', 'Cl₂'])).toBe(1);
    expect(scoreShort(q, ['methane', 'oxygen'])).toBe(0.5);
    expect(scoreShort(q, ['', ''])).toBe(0);
  });
});
