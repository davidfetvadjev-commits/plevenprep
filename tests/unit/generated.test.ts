import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scoreShort } from '../../src/core/normalize';
import type { Question } from '../../src/core/types';

const DIR = join(__dirname, '../../public/data/biology/chapters');
const generated: Question[] = readdirSync(DIR)
  .filter((f) => f.endsWith('.json'))
  .flatMap((f) => JSON.parse(readFileSync(join(DIR, f), 'utf8')) as Question[])
  .filter((q) => q.source === 'generated');

describe('neue Biologie-Fragen', () => {
  it('150 Fragen, Lösungsbuchstaben ausgewogen verteilt', () => {
    expect(generated.length).toBe(150);
    const mc = generated.filter((q) => q.part === 'A');
    const counts = ['A', 'B', 'C', 'D'].map((l) => mc.filter((q) => q.answer === l).length);
    for (const c of counts) expect(c).toBeGreaterThan(mc.length * 0.15);
  });

  it('jede erste akzeptierte Kurzantwort wird als richtig gewertet', () => {
    for (const q of generated.filter((x) => x.type === 'short')) {
      const f = q.short!.fields[0];
      const answer = f.accept ? f.accept[0] : f.keywords!.map((g) => g[0]).join(', ');
      expect(scoreShort(q, [answer]), q.id).toBe(1);
    }
  });

  it('typische falsche Kurzantworten werden nicht als richtig gewertet', () => {
    const wrong: Record<string, string> = {
      'bio-b09-g05': 'ureter',
      'bio-b20-g12': '46',
      'bio-b22-g07': 'tRNA',
      'bio-b13-g06': 'insulin',
      'bio-b24-g14': '9:3:3:1',
      'bio-b03-g08': 'red bone marrow',
    };
    for (const [id, a] of Object.entries(wrong)) {
      const q = generated.find((x) => x.id === id)!;
      expect(scoreShort(q, [a]), id).toBe(0);
    }
  });
});
