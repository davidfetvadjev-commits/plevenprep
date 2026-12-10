import { html, raw, type Raw } from '../core/dom';
import { renderMarkup } from '../core/markup';
import type { AnswerRecord, Lang, OptionId, Question, Subject } from '../core/types';

export function optionLabel(subject: Subject, id: OptionId): string {
  return subject === 'chemistry' ? id.toLowerCase() : id;
}

const T = {
  de: {
    correct: 'Richtig!',
    wrong: 'Leider falsch',
    partial: 'Teilweise richtig',
    answer: 'Richtige Antwort',
    why: 'Warum?',
    others: 'Warum die anderen nicht passen',
    sample: 'Musterlösung',
    keyNote: 'Hinweis zum Lösungsblatt',
    toggle: 'English',
    skipped: 'Nicht beantwortet',
  },
  en: {
    correct: 'Correct!',
    wrong: 'Incorrect',
    partial: 'Partly correct',
    answer: 'Correct answer',
    why: 'Why?',
    others: 'Why the others are wrong',
    sample: 'Model answer',
    keyNote: 'Note on the answer key',
    toggle: 'Deutsch',
    skipped: 'Not answered',
  },
};

/** Erklärungsblock für eine beantwortete Frage. */
export function explainBlock(q: Question, rec: AnswerRecord | undefined, lang: Lang, opts: { showVerdict?: boolean } = {}): Raw {
  const t = T[lang];
  const ex = q.explanation[lang] ?? q.explanation.de;
  const showVerdict = opts.showVerdict !== false;
  const cls = !rec || rec.pending ? 'neutral' : rec.score === 1 ? 'ok' : rec.score === 0.5 ? 'partial' : 'bad';
  const verdict = !rec ? t.skipped : rec.score === 1 ? t.correct : rec.score === 0.5 ? t.partial : rec.choice || rec.text?.some(Boolean) ? t.wrong : t.skipped;

  const correctOpt = q.options?.find((o) => o.id === q.answer);
  const wrongNotes = Object.entries(ex.wrong ?? {}).filter(([id]) => id !== q.answer) as [OptionId, string][];

  return html`<div class="feedback explain ${cls}" role="status" aria-live="polite">
    <div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
      ${showVerdict && !rec?.pending ? html`<h3>${verdict}</h3>` : html`<h3>${t.why}</h3>`}
      <button type="button" class="btn btn-ghost btn-small" data-action="toggle-lang"
        aria-label="Erklärungssprache wechseln">${t.toggle}</button>
    </div>
    ${correctOpt
      ? html`<p><strong>${t.answer}: ${optionLabel(q.subject, correctOpt.id)}</strong> – ${raw(renderMarkup(correctOpt.text))}</p>`
      : ''}
    ${q.short ? html`<div class="sample"><span class="label">${t.sample}</span><div>${raw(renderMarkup(q.short.sample))}</div></div>` : ''}
    <p style="margin-top:12px">${raw(renderMarkup(ex.why))}</p>
    ${wrongNotes.length
      ? html`<p style="margin:12px 0 0"><strong>${t.others}:</strong></p>
          <ul>
            ${wrongNotes.map(([id, note]) => html`<li><strong>${optionLabel(q.subject, id)}</strong> – ${raw(renderMarkup(note))}</li>`)}
          </ul>`
      : ''}
    ${q.origin?.keyNote ? html`<div class="key-note"><strong>${t.keyNote}:</strong> ${q.origin.keyNote[lang]}</div>` : ''}
  </div>`;
}
