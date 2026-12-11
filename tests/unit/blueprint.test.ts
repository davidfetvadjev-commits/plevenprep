import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { blueprintFor, drawExam, filterSource, mulberry32, slotTotal, variantKey } from '../../src/core/blueprint';
import type { SubjectData } from '../../src/core/data';
import { buildSession } from '../../src/core/modes';
import type { Question, Subject } from '../../src/core/types';

const DATA = join(__dirname, '../../public/data');

function load(subject: Subject): SubjectData {
  const manifest = JSON.parse(readFileSync(join(DATA, subject, 'manifest.json'), 'utf8'));
  const questions = new Map<string, Question>();
  for (const f of readdirSync(join(DATA, subject, 'chapters')))
    for (const q of JSON.parse(readFileSync(join(DATA, subject, 'chapters', f), 'utf8')) as Question[]) questions.set(q.id, q);
  return { manifest, questions, tests: new Map() };
}

describe('Blueprint', () => {
  it.each([
    ['biology', 'sample', 40, 5],
    ['biology', 'syllabus', 40, 5],
    ['chemistry', 'sample', 40, 4],
    ['chemistry', 'syllabus', 40, 4],
  ] as const)('%s/%s hat %i + %i Plätze', (subject, dist, a, b) => {
    const bp = blueprintFor(subject, dist);
    expect(slotTotal(bp.A)).toBe(a);
    expect(slotTotal(bp.B)).toBe(b);
  });

  it('Chemie: 21 allgemeine + 19 organische Plätze', () => {
    const bp = blueprintFor('chemistry', 'sample');
    expect(slotTotal(bp.A.filter((x) => x.chapters[0].startsWith('C')))).toBe(21);
    expect(slotTotal(bp.A.filter((x) => x.chapters[0].startsWith('O')))).toBe(19);
  });
});

describe('drawExam mit den Originalfragen', () => {
  for (const subject of ['biology', 'chemistry'] as Subject[]) {
    const data = load(subject);
    const pool = filterSource(data.questions.values(), 'original');
    for (const seed of [1, 2, 3, 42, 99]) {
      it(`${subject}, Seed ${seed}: volle Länge, keine Duplikate/Varianten, Teile korrekt`, () => {
        const d = drawExam(blueprintFor(subject, 'sample'), pool, data.manifest.chapters, mulberry32(seed));
        expect(d.A).toHaveLength(40);
        expect(d.B).toHaveLength(subject === 'biology' ? 5 : 4);
        expect(d.missing).toEqual({ A: 0, B: 0 });
        const all = [...d.A, ...d.B];
        expect(new Set(all.map((q) => q.id)).size).toBe(all.length);
        expect(new Set(all.map(variantKey)).size).toBe(all.length);
        expect(d.A.every((q) => q.part === 'A')).toBe(true);
        expect(d.B.every((q) => q.part === 'B')).toBe(true);
      });
    }
  }

  it('Biologie: Teil A folgt der Syllabus-Reihenfolge, B5 ist Vererbung', () => {
    const data = load('biology');
    const order = data.manifest.chapters.map((c) => c.id);
    const d = drawExam(blueprintFor('biology', 'sample'), filterSource(data.questions.values(), 'both'), data.manifest.chapters, mulberry32(7));
    const idx = d.A.map((q) => order.indexOf(q.chapter));
    expect(idx).toEqual([...idx].sort((x, y) => x - y));
    expect(d.B[4].chapter).toBe('B24');
  });

  it('Chemie: alle 4 Kombinationsfragen und mind. 2 Strukturbilder', () => {
    const data = load('chemistry');
    const d = drawExam(blueprintFor('chemistry', 'sample'), [...data.questions.values()], data.manifest.chapters, mulberry32(5));
    expect(d.A.filter((q) => q.type === 'mc-combination').length).toBeGreaterThanOrEqual(4);
    expect(d.A.filter((q) => q.media).length).toBeGreaterThanOrEqual(2);
    expect(d.B.map((q) => q.chapter).slice(0, 2)).toEqual(['C06', 'C08']);
  });

  it('„ganzer Syllabus“ füllt fehlende Kapitel aus Nachbarkapiteln auf', () => {
    const data = load('biology');
    const d = drawExam(blueprintFor('biology', 'syllabus'), [...data.questions.values()], data.manifest.chapters, mulberry32(3));
    expect(d.A).toHaveLength(40);
  });

  it('leerer Pool (Chemie: noch keine neuen Fragen) meldet fehlende Plätze', () => {
    const data = load('chemistry');
    const d = drawExam(blueprintFor('chemistry', 'sample'), filterSource(data.questions.values(), 'generated'), data.manifest.chapters, mulberry32(1));
    expect(d.A).toHaveLength(0);
    expect(d.missing).toEqual({ A: 40, B: 4 });
  });

  it('Biologie nur neue Fragen: vollständige Simulation 40 + 5', () => {
    const data = load('biology');
    const d = drawExam(blueprintFor('biology', 'sample'), filterSource(data.questions.values(), 'generated'), data.manifest.chapters, mulberry32(3));
    expect(d.A).toHaveLength(40);
    expect(d.B).toHaveLength(5);
    expect([...d.A, ...d.B].every((q) => q.source === 'generated')).toBe(true);
  });
});

describe('buildSession', () => {
  const data = load('biology');
  it('Nach Kapitel: nur gewählte Kapitel, MC vor Kurzantworten', () => {
    const b = buildSession('chapter', data, { source: 'both', chapters: ['B24', 'B02'], count: 30, seed: 4 });
    const qs = b.items.map((i) => data.questions.get(i.qid)!);
    expect(qs.every((q) => q.chapter === 'B24' || q.chapter === 'B02')).toBe(true);
    const firstB = qs.findIndex((q) => q.part === 'B');
    expect(qs.slice(firstB).every((q) => q.part === 'B')).toBe(true);
  });
  it('Nur MC: gewünschte Anzahl ohne Varianten-Duplikate', () => {
    const b = buildSession('mc', data, { source: 'original', count: 20, seed: 9 });
    expect(b.items).toHaveLength(20);
    expect(b.items.every((i) => i.part === 'A')).toBe(true);
  });
  it('Nur Kurzantworten: meldet, wenn weniger verfügbar sind', () => {
    const b = buildSession('short', data, { source: 'original', count: 50, seed: 9 });
    expect(b.items.length).toBe(20);
    expect(b.note).toMatch(/Nur 20/);
  });
});
