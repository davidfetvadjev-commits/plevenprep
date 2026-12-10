import { html, mount, onAction, raw, type Raw } from '../core/dom';
import { loadSubject, SUBJECTS } from '../core/data';
import { recordLate } from '../core/finish';
import { renderMarkup } from '../core/markup';
import { errorBoxIds } from '../core/progress';
import { loadSession, pendingIds, saveSession, startSession, summarize } from '../core/session';
import { getSettings, updateSettings } from '../core/settings';
import type { AnswerRecord, Question, Score } from '../core/types';
import { explainBlock, optionLabel } from '../ui/explain';
import { hydrateMolecules } from '../ui/molecules';

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));

export async function renderResult(main: HTMLElement): Promise<(() => void) | void> {
  const s = loadSession();
  if (!s) {
    location.hash = '#/';
    return;
  }
  if (!s.finishedAt) {
    location.hash = '#/quiz';
    return;
  }
  const data = await loadSubject(s.subject);
  const chapterTitle = new Map(data.manifest.chapters.map((c) => [c.id, c.title.de]));
  const numberOf = (qid: string) => {
    const item = s.items.find((i) => i.qid === qid)!;
    return { part: item.part, n: s.items.filter((i) => i.part === item.part).indexOf(item) + 1 };
  };

  const questionHead = (q: Question): Raw => html`
    ${q.media?.scheme || q.media?.molecule ? html`<figure class="q-figure" data-mol="${q.media.scheme ?? q.media.molecule}"></figure>` : ''}
    ${q.statements ? html`<ul class="q-statements">${q.statements.map((st) => html`<li><b>${st.label})</b><span>${raw(renderMarkup(st.text))}</span></li>`)}</ul>` : ''}`;

  const yourAnswer = (q: Question, m: AnswerRecord) =>
    m.choice
      ? `${optionLabel(q.subject, m.choice)} – ${q.options?.find((o) => o.id === m.choice)?.text ?? ''}`
      : m.text?.filter(Boolean).join(' · ') || '— (nicht beantwortet)';

  const draw = () => {
    const lang = getSettings().explainLang;
    const sum = summarize(s, data.questions);
    const pending = pendingIds(s);
    const mistakes = sum.mistakes.filter((m) => !m.pending);
    const pct = sum.max ? Math.round((sum.total / sum.max) * 100) : 0;
    const boxCount = errorBoxIds(s.subject).length;

    mount(
      main,
      html`
        <h1 class="page-title">Auswertung</h1>
        <p class="page-lead">${SUBJECTS[s.subject].de} · ${s.title}</p>
        ${s.timeUp ? html`<div class="notice" role="status"><strong>Die Zeit ist abgelaufen.</strong> Unbeantwortete Fragen zählen als falsch.</div>` : ''}
        <section class="card score-hero" aria-label="Gesamtergebnis">
          <span class="label">Gesamt</span>
          <div class="score" data-testid="score">${fmt(sum.total)} / ${sum.max}</div>
          <p class="muted">${pct} % richtig${pending.length ? ` · ${pending.length} Selbstbewertung(en) offen` : ''}</p>
          <div class="score-parts">
            ${sum.parts.map(
              (p) => html`<div class="score-part" data-testid="score-${p.part}">
                <span class="label">Teil ${p.part}</span>
                <strong>${fmt(p.points)} / ${p.max}</strong>
              </div>`,
            )}
          </div>
          <p class="small muted" style="margin:12px 0 0">Kurzantworten: richtig = 1, teilweise = ½, falsch = 0 (eigene Konvention –
          die offizielle Punktevergabe ist nicht veröffentlicht).</p>
        </section>

        ${pending.length
          ? html`<section class="card" aria-labelledby="pend-h" data-testid="pending">
              <span class="label" id="pend-h">Selbst bewerten (${pending.length})</span>
              <p class="small muted" style="margin-top:0">Vergleiche deine Antwort mit der Musterlösung.</p>
              ${pending.map((qid) => {
                const q = data.questions.get(qid)!;
                const m = s.answers[qid];
                const { part, n } = numberOf(qid);
                return html`<div class="pending-item">
                  <p class="pending-q"><span class="badge partial">${part} ${n}</span> ${raw(renderMarkup(q.stem))}</p>
                  ${questionHead(q)}
                  <p><strong>Deine Antwort:</strong> ${yourAnswer(q, m)}</p>
                  ${explainBlock(q, m, lang)}
                  <div class="self-rate" role="group" aria-label="Selbstbewertung">
                    <button class="btn btn-success" data-action="rate" data-qid="${qid}" data-score="1" data-testid="rate-richtig">richtig</button>
                    <button class="btn btn-partial" data-action="rate" data-qid="${qid}" data-score="0.5" data-testid="rate-teilweise">teilweise</button>
                    <button class="btn btn-danger" data-action="rate" data-qid="${qid}" data-score="0" data-testid="rate-falsch">falsch</button>
                  </div>
                </div>`;
              })}
            </section>`
          : ''}

        <div class="btn-row" style="margin-bottom:16px">
          ${mistakes.length
            ? html`<button class="btn btn-danger" data-action="retry" data-testid="retry">Falsche Fragen wiederholen (${mistakes.length})</button>`
            : ''}
          <a class="btn btn-primary" href="#/s/${s.subject}" data-testid="to-subject">Zur Fachübersicht</a>
        </div>
        ${boxCount
          ? html`<p class="small notice-inline" data-testid="box-info">In der Fehlerkiste: <strong>${boxCount}</strong> Frage(n). Eine Frage verlässt sie nach 2× richtig in Folge.</p>`
          : ''}

        <section class="card" aria-labelledby="ch-h">
          <span class="label" id="ch-h">Nach Kapitel</span>
          <div class="bar-list">
            ${sum.chapters.map((c) => {
              const r = c.max ? c.points / c.max : 0;
              return html`<div class="bar-item">
                <div class="bar-head"><span>${c.chapter} · ${chapterTitle.get(c.chapter) ?? ''}</span><strong>${fmt(c.points)}/${c.max}</strong></div>
                <div class="bar ${r < 0.5 ? 'low' : r < 0.8 ? 'mid' : ''}"><span style="width:${r * 100}%"></span></div>
              </div>`;
            })}
          </div>
        </section>

        <section class="card" aria-labelledby="err-h">
          <span class="label" id="err-h">Fehler &amp; Erklärungen</span>
          ${mistakes.length === 0 ? html`<p class="empty">Keine Fehler – stark! 🎉</p>` : ''}
          ${mistakes.map((m) => {
            const q = data.questions.get(m.qid);
            if (!q) return '';
            const { part, n } = numberOf(m.qid);
            return html`<details class="err">
              <summary>
                <span class="badge ${m.score === 0.5 ? 'partial' : ''}">${part} ${n}</span>
                <span>${raw(renderMarkup(q.stem))}</span>
              </summary>
              <div class="err-body">
                ${questionHead(q)}
                <p><strong>Deine Antwort:</strong> ${raw(renderMarkup(yourAnswer(q, m)))}</p>
                ${explainBlock(q, m, lang)}
              </div>
            </details>`;
          })}
        </section>
      `,
    );
    hydrateMolecules(main.querySelector('[data-testid="pending"]') ?? document.createElement('div'));
    main.querySelectorAll('details.err').forEach((d) => d.addEventListener('toggle', () => hydrateMolecules(d), { once: true }));
  };
  draw();

  const redraw = () => {
    const y = window.scrollY;
    const open = [...main.querySelectorAll('details.err')].map((d) => (d as HTMLDetailsElement).open);
    draw();
    main.querySelectorAll<HTMLDetailsElement>('details.err').forEach((d, i) => (d.open = open[i] ?? false));
    window.scrollTo(0, y);
  };

  return onAction(main, {
    retry: () => {
      const wrong = new Set(summarize(s, data.questions).mistakes.filter((m) => !m.pending).map((m) => m.qid));
      startSession({
        subject: s.subject,
        title: `Wiederholung: ${s.title.replace(/^Wiederholung: /, '')}`,
        mode: 'retry',
        items: s.items.filter((i) => wrong.has(i.qid)),
        feedback: getSettings().mcFeedback,
      });
    },
    rate: (el) => {
      const qid = el.dataset.qid!;
      const rec = s.answers[qid];
      if (!rec) return;
      rec.score = Number(el.dataset.score) as Score;
      rec.self = true;
      rec.pending = false;
      saveSession(s);
      recordLate(s, qid, rec.score);
      redraw();
    },
    'toggle-lang': () => {
      updateSettings({ explainLang: getSettings().explainLang === 'de' ? 'en' : 'de' });
      redraw();
    },
  });
}
