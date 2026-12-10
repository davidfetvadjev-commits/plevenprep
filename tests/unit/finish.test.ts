import { beforeEach, describe, expect, it } from 'vitest';
import { finishSession } from '../../src/core/finish';
import { _clearCache, getProgress } from '../../src/core/progress';
import { newSession } from '../../src/core/session';
import type { Question } from '../../src/core/types';

// Minimaler localStorage-Ersatz für Node
const store = new Map<string, string>();
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};

const q = (id: string): Question =>
  ({
    id,
    subject: 'biology',
    part: 'A',
    type: 'mc',
    chapter: 'B02',
    syllabusTopic: '1',
    difficulty: 2,
    source: 'original',
    stem: 'x',
    options: [
      { id: 'A', text: 'a' },
      { id: 'B', text: 'b' },
    ],
    answer: 'A',
    explanation: { de: { why: '', wrong: {} }, en: { why: '', wrong: {} } },
    glossary: [],
  }) as Question;

describe('finishSession', () => {
  beforeEach(() => {
    store.clear();
    _clearCache();
  });

  it('übernimmt beantwortete und übersprungene Fragen, aber keine nie gezeigten', () => {
    const ids = ['q1', 'q2', 'q3', 'q4', 'q5'];
    const questions = new Map(ids.map((id) => [id, q(id)]));
    const s = newSession({ subject: 'biology', title: 't', mode: 'exam', items: ids.map((qid) => ({ qid, part: 'A' as const })), feedback: 'instant' });
    s.answers.q1 = { qid: 'q1', score: 1, choice: 'A' };
    s.answers.q3 = { qid: 'q3', score: 0, choice: 'B' };
    s.index = 3; // q2 übersprungen, q4 wird gerade angezeigt, q5 nie gesehen
    finishSession(s, questions, { timeUp: true });
    const p = getProgress();
    expect(Object.keys(p.stats).sort()).toEqual(['q1', 'q2', 'q3']);
    expect(Object.keys(p.errorBox.biology).sort()).toEqual(['q2', 'q3']);
    expect(s.timeUp).toBe(true);
    expect(p.runs.at(-1)).toMatchObject({ points: 1, max: 5 });
  });
});
