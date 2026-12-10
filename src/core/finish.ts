import { recordResults } from './progress';
import { saveSession, summarize, type Session } from './session';
import type { Question, Score } from './types';

/**
 * Schließt einen Durchgang ab und übernimmt die Antworten in den Lernfortschritt (Statistik + Fehlerkiste).
 * - Beantwortete Fragen zählen mit ihrer Punktzahl.
 * - Übersprungene Fragen (vor der aktuellen Position) zählen als falsch und kommen in die Fehlerkiste.
 * - Fragen, die nie angezeigt wurden (z. B. weil die Zeit abgelaufen ist), zählen in der Punktzahl
 *   als falsch, werden aber nicht in Statistik/Fehlerkiste übernommen.
 * - Kurzantworten mit offener Selbstbewertung werden erst übernommen, wenn sie bewertet sind (recordLate).
 */
export function finishSession(s: Session, questions: Map<string, Question>, opts: { timeUp?: boolean } = {}): void {
  s.finishedAt = Date.now();
  if (opts.timeUp) s.timeUp = true;
  const results = s.items
    .filter((i, pos) => {
      const a = s.answers[i.qid];
      return a ? !a.pending : pos < s.index;
    })
    .map((i) => ({ qid: i.qid, score: (s.answers[i.qid]?.score ?? 0) as Score }));
  const sum = summarize(s, questions);
  recordResults(s.subject, results, { mode: s.mode, title: s.title, points: sum.total, max: sum.max });
  s.recorded = results.map((r) => r.qid);
  saveSession(s);
}

/** Nachträglich (Selbstbewertung auf der Ergebnisseite) bewertete Antwort übernehmen. */
export function recordLate(s: Session, qid: string, score: Score): void {
  s.recorded ??= [];
  if (s.recorded.includes(qid)) return;
  recordResults(s.subject, [{ qid, score }]);
  s.recorded.push(qid);
  saveSession(s);
}
