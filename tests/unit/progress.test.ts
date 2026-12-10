import { describe, expect, it } from 'vitest';
import { applyAnswer, chapterProgress, emptyProgress, normalizeProgress } from '../../src/core/progress';
import type { Question } from '../../src/core/types';

describe('Fehlerkiste', () => {
  it('falsche Antwort → in die Kiste; erst nach 2× richtig in Folge wieder draußen', () => {
    const p = emptyProgress();
    applyAnswer(p, 'biology', 'q1', 0);
    expect(p.errorBox.biology.q1.streak).toBe(0);
    applyAnswer(p, 'biology', 'q1', 1);
    expect(p.errorBox.biology.q1.streak).toBe(1);
    applyAnswer(p, 'biology', 'q1', 1);
    expect(p.errorBox.biology.q1).toBeUndefined();
  });
  it('ein Fehler zwischendurch setzt die Serie zurück; teilweise zählt als Fehler', () => {
    const p = emptyProgress();
    applyAnswer(p, 'chemistry', 'q2', 0);
    applyAnswer(p, 'chemistry', 'q2', 1);
    applyAnswer(p, 'chemistry', 'q2', 0.5);
    expect(p.errorBox.chemistry.q2).toMatchObject({ streak: 0, wrong: 2 });
    applyAnswer(p, 'chemistry', 'q2', 1);
    applyAnswer(p, 'chemistry', 'q2', 1);
    expect(p.errorBox.chemistry.q2).toBeUndefined();
  });
  it('richtige Antworten ohne vorherigen Fehler landen nicht in der Kiste', () => {
    const p = emptyProgress();
    applyAnswer(p, 'biology', 'q3', 1);
    expect(p.errorBox.biology).toEqual({});
    expect(p.stats.q3).toMatchObject({ seen: 1, points: 1, last: 1 });
  });
});

describe('Kapitelfortschritt', () => {
  it('zählt beantwortete Fragen und den Anteil richtig (letztes Ergebnis)', () => {
    const qs = [
      { id: 'a', chapter: 'B01' },
      { id: 'b', chapter: 'B01' },
      { id: 'c', chapter: 'B01' },
      { id: 'd', chapter: 'B02' },
    ] as Question[];
    const p = emptyProgress();
    applyAnswer(p, 'biology', 'a', 1);
    applyAnswer(p, 'biology', 'b', 0);
    applyAnswer(p, 'biology', 'b', 1);
    const cp = chapterProgress(qs, p);
    expect(cp.get('B01')).toEqual({ chapter: 'B01', total: 3, answered: 2, correct: 1 });
    expect(cp.get('B02')).toEqual({ chapter: 'B02', total: 1, answered: 0, correct: 0 });
  });
});

describe('Import', () => {
  it('lehnt fremde Formate ab und übernimmt gültige Daten', () => {
    expect(() => normalizeProgress({ foo: 1 })).toThrow();
    const p = emptyProgress();
    applyAnswer(p, 'biology', 'x', 0);
    const back = normalizeProgress(JSON.parse(JSON.stringify(p)));
    expect(back.errorBox.biology.x.streak).toBe(0);
  });
});
