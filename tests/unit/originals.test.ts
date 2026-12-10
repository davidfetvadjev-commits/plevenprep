import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { scoreShort } from '../../src/core/normalize';
import { scoreMc } from '../../src/core/session';
import type { Question, TestManifest } from '../../src/core/types';

const DATA = join(__dirname, '../../public/data');

function load(subject: string) {
  const qs = new Map<string, Question>();
  for (const f of readdirSync(join(DATA, subject, 'chapters')))
    for (const q of JSON.parse(readFileSync(join(DATA, subject, 'chapters', f), 'utf8')) as Question[]) qs.set(q.id, q);
  const tests = readdirSync(join(DATA, subject, 'tests')).map(
    (f) => JSON.parse(readFileSync(join(DATA, subject, 'tests', f), 'utf8')) as TestManifest,
  );
  return { qs, tests };
}

// Lösungsschlüssel der offiziellen Lösungsblätter (Bio T1 A10: Blatt markiert D, gewertet wird C)
const KEYS: Record<string, string[]> = {
  biology: [
    'DCCBCBBCCCBABCABCABBDBACABBCBBBABDCBDCDA',
    'BDDCACBDADDBBBBBCBACCCCBBBCAACDDADADBBAA'.slice(0, 20) + 'CCCBBBCAACDDADADBBAA',
    'CCCDBCDDDCABADBBBCAABBDBBCADAACCBADCBADD',
    'CCCDDCBABBCBBBCBADACAABCCBDBAABBCAACADDA',
  ],
  chemistry: ['BBCBBABCCDBDCCCACBDBAACDDCDCBABDBBBDACCB'],
};

describe.each(['biology', 'chemistry'])('%s – Originaltests', (subject) => {
  const { qs, tests } = load(subject);
  it.each(tests.map((t, i): [string, number] => [t.id, i]))('%s: Lösungsschlüssel ergibt volle Punktzahl', (_id: string, i: number) => {
    const t = tests[i];
    const key = KEYS[subject][Number(t.id.split('-')[1]) - 1];
    const answers = t.parts.A.map((id) => qs.get(id)!.answer);
    expect(answers.join('')).toBe(key);
    expect(t.parts.A.reduce((s, id) => s + scoreMc(qs.get(id)!, qs.get(id)!.answer), 0)).toBe(40);
  });
  it('einfeldrige Auto-Kurzantworten: die Musterlösung wird als richtig erkannt', () => {
    for (const q of qs.values()) {
      if (q.type !== 'short' || q.short?.mode !== 'auto' || q.short.fields.length !== 1) continue;
      expect([q.id, scoreShort(q, [q.short.sample])]).toEqual([q.id, 1]);
    }
  });
});
