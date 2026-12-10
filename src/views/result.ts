import { html, mount, onAction, raw } from '../core/dom';
import { loadSubject, SUBJECTS } from '../core/data';
import { renderMarkup } from '../core/markup';
import { loadSession, newSession, saveSession, summarize } from '../core/session';
import { getSettings, updateSettings } from '../core/settings';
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
  const sum = summarize(s, data.questions);
  const chapterTitle = new Map(data.manifest.chapters.map((c) => [c.id, c.title.de]));
  const pct = sum.max ? Math.round((sum.total / sum.max) * 100) : 0;

  const draw = () => {
    const lang = getSettings().explainLang;
    mount(
      main,
      html`
        <h1 class="page-title">Auswertung</h1>
        <p class="page-lead">${SUBJECTS[s.subject].de} · ${s.title}</p>
        <section class="card score-hero" aria-label="Gesamtergebnis">
          <span class="label">Gesamt</span>
          <div class="score" data-testid="score">${fmt(sum.total)} / ${sum.max}</div>
          <p class="muted">${pct} % richtig</p>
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

        <div class="btn-row" style="margin-bottom:16px">
          ${sum.mistakes.length
            ? html`<button class="btn btn-danger" data-action="retry" data-testid="retry">Falsche Fragen wiederholen (${sum.mistakes.length})</button>`
            : ''}
          <a class="btn btn-primary" href="#/s/${s.subject}">Zur Fachübersicht</a>
        </div>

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
          ${sum.mistakes.length === 0 ? html`<p class="empty">Keine Fehler – stark! 🎉</p>` : ''}
          ${sum.mistakes.map((m) => {
            const q = data.questions.get(m.qid);
            if (!q) return '';
            const item = s.items.find((i) => i.qid === m.qid)!;
            const num = s.items.filter((i) => i.part === item.part).indexOf(item) + 1;
            const yours = m.choice
              ? `${optionLabel(q.subject, m.choice)} – ${q.options?.find((o) => o.id === m.choice)?.text ?? ''}`
              : m.text?.filter(Boolean).join(' · ') || '—';
            return html`<details class="err">
              <summary>
                <span class="badge ${m.score === 0.5 ? 'partial' : ''}">${item.part} ${num}</span>
                <span>${raw(renderMarkup(q.stem))}</span>
              </summary>
              <div class="err-body">
                ${q.media?.scheme || q.media?.molecule ? html`<figure class="q-figure" data-mol="${q.media.scheme ?? q.media.molecule}"></figure>` : ''}
                ${q.statements ? html`<ul class="q-statements">${q.statements.map((st) => html`<li><b>${st.label})</b><span>${raw(renderMarkup(st.text))}</span></li>`)}</ul>` : ''}
                <p><strong>Deine Antwort:</strong> ${raw(renderMarkup(yours))}</p>
                ${explainBlock(q, m, lang)}
              </div>
            </details>`;
          })}
        </section>
      `,
    );
    main.querySelectorAll('details.err').forEach((d) => d.addEventListener('toggle', () => hydrateMolecules(d), { once: true }));
  };
  draw();

  return onAction(main, {
    retry: () => {
      const items = s.items.filter((i) => sum.mistakes.some((m) => m.qid === i.qid));
      const r = newSession({
        subject: s.subject,
        title: `Wiederholung: ${s.title}`,
        mode: 'retry',
        items,
        feedback: getSettings().mcFeedback,
      });
      saveSession(r);
      location.hash = '#/quiz';
    },
    'toggle-lang': () => {
      updateSettings({ explainLang: getSettings().explainLang === 'de' ? 'en' : 'de' });
      const open = [...main.querySelectorAll('details.err')].map((d) => (d as HTMLDetailsElement).open);
      draw();
      main.querySelectorAll<HTMLDetailsElement>('details.err').forEach((d, i) => (d.open = open[i]));
    },
  });
}
