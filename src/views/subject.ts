import { html, ICONS, mount, onAction, raw } from '../core/dom';
import { filterSource, type SourceFilter } from '../core/blueprint';
import { loadSubject, SUBJECTS } from '../core/data';
import { buildSession } from '../core/modes';
import { chapterProgress, errorBoxIds, subjectProgress } from '../core/progress';
import { loadSession, startSession } from '../core/session';
import { getSettings, updateSettings } from '../core/settings';
import type { Subject } from '../core/types';
import { chipKeys, chips, progressBars } from '../ui/controls';

export const SOURCE_OPTIONS = (counts: Record<SourceFilter, number>) => [
  { value: 'original' as const, label: 'Original', hint: String(counts.original) },
  { value: 'generated' as const, label: 'Neu', hint: String(counts.generated) },
  { value: 'both' as const, label: 'Beide', hint: String(counts.both) },
];

export async function renderSubject(main: HTMLElement, subject: Subject): Promise<() => void> {
  const data = await loadSubject(subject);
  const meta = SUBJECTS[subject];
  const all = [...data.questions.values()];
  const counts: Record<SourceFilter, number> = {
    original: all.filter((q) => q.source === 'original').length,
    generated: all.filter((q) => q.source === 'generated').length,
    both: all.length,
  };

  const draw = () => {
    const settings = getSettings();
    const pool = filterSource(all, settings.sourceFilter);
    const mc = pool.filter((q) => q.part === 'A').length;
    const sa = pool.filter((q) => q.part === 'B').length;
    const errors = errorBoxIds(subject).filter((id) => data.questions.has(id));
    const prog = subjectProgress(all);
    const chProg = chapterProgress(all);
    const running = loadSession();
    const weakest = [...chProg.values()]
      .filter((c) => c.answered >= 3)
      .sort((a, b) => a.correct - b.correct)
      .slice(0, 3);
    const title = new Map(data.manifest.chapters.map((c) => [c.id, c.title.de]));

    const mode = (id: string, icon: keyof typeof ICONS, label: string, sub: string, href?: string, disabled = false) =>
      href
        ? html`<a class="mode-item ${disabled ? 'is-disabled' : ''}" href="${href}" data-testid="mode-${id}" ${disabled ? raw('aria-disabled="true" tabindex="-1"') : ''}>
            <span class="mode-ico">${raw(ICONS[icon])}</span>
            <span class="mode-text"><strong>${label}</strong><span>${sub}</span></span>
            <span class="chev">${raw(ICONS.chevron)}</span>
          </a>`
        : html`<button class="mode-item" data-action="start-errors" data-testid="mode-${id}" ${disabled ? 'disabled' : ''}>
            <span class="mode-ico">${raw(ICONS[icon])}</span>
            <span class="mode-text"><strong>${label}</strong><span>${sub}</span></span>
            <span class="chev">${raw(ICONS.chevron)}</span>
          </button>`;

    mount(
      main,
      html`
        <h1 class="page-title">${meta.de}</h1>
        <p class="page-lead">${meta.total} · ${data.manifest.chapters.length} Kapitel</p>
        ${running && !running.finishedAt && running.subject === subject
          ? html`<div class="notice" role="status"><strong>Laufender Durchgang:</strong> ${running.title}
              <div class="btn-row" style="margin-top:8px"><a class="btn btn-success" href="#/quiz" data-testid="resume">Fortsetzen</a></div></div>`
          : ''}

        <section class="card" aria-labelledby="modes-h">
          <span class="label" id="modes-h">Üben</span>
          <div class="filter-row">
            <span class="small muted" id="src-l">Fragen</span>
            ${chips('source', 'Fragenquelle', SOURCE_OPTIONS(counts), settings.sourceFilter)}
          </div>
          ${settings.sourceFilter === 'generated' && counts.generated === 0
            ? html`<p class="small notice-inline">Neue Fragen kommen in der nächsten Ausbaustufe – bis dahin „Original“ oder „Beide“ wählen.</p>`
            : ''}
          <div class="mode-list">
            ${mode('exam', 'exam', 'Prüfungssimulation', `Wie ein echter Test: ${meta.total}, Themenverteilung der Mustertests`, `#/s/${subject}/exam`, pool.length === 0)}
            ${mode('mc', 'list', 'Nur Multiple Choice', `${mc} Fragen im Pool`, `#/s/${subject}/mc`, mc === 0)}
            ${mode('short', 'pen', 'Nur Kurzantworten', `${sa} Aufgaben im Pool`, `#/s/${subject}/short`, sa === 0)}
            ${mode('chapter', 'book', 'Nach Kapitel', 'Kapitel aus dem Syllabus wählen, Anzahl frei', `#/s/${subject}/chapters`, pool.length === 0)}
            ${mode(
              'errors',
              'box',
              `Fehlerkiste (${errors.length})`,
              errors.length ? 'Falsch beantwortete Fragen – raus erst nach 2× richtig in Folge' : 'Leer – falsch beantwortete Fragen landen hier',
              undefined,
              errors.length === 0,
            )}
          </div>
        </section>

        <section class="card" aria-labelledby="tests-h">
          <span class="label" id="tests-h">Original-Mustertests</span>
          <p class="small muted">Exakt wie die veröffentlichten Mustertests: gleiche Fragen, gleiche Reihenfolge.</p>
          <div class="mode-list">
            ${data.manifest.tests.map((t) => {
              const tm = data.tests.get(t.id);
              return html`<button class="mode-item" data-action="start-test" data-test="${t.id}" data-testid="start-${t.id}">
                <span class="mode-ico">${raw(ICONS.exam)}</span>
                <span class="mode-text"><strong>${t.title}</strong><span>${tm ? `${tm.parts.A.length} MC · ${tm.parts.B.length} Kurzantworten` : ''}</span></span>
                <span class="chev">${raw(ICONS.chevron)}</span>
              </button>`;
            })}
          </div>
        </section>

        <section class="card" aria-labelledby="ref-h">
          <span class="label" id="ref-h">Nachschlagen</span>
          <div class="mode-list">
            ${mode('glossary', 'book', 'Glossar', 'Fachbegriffe Englisch/Deutsch mit kurzer Erklärung', `#/glossary/${subject}`)}
            ${subject === 'chemistry'
              ? mode('molecules', 'molecule', 'Strukturformeln', 'Moleküle zum Antippen: funktionelle Gruppen, Name, Summenformel', '#/molecules')
              : ''}
          </div>
        </section>

        <section class="card" aria-labelledby="prog-h">
          <span class="label" id="prog-h">Dein Fortschritt</span>
          ${progressBars(prog.answered, prog.total, prog.correct)}
          ${weakest.length
            ? html`<p class="small" style="margin:12px 0 4px"><strong>Hier lohnt sich Üben:</strong></p>
                <ul class="weak-list">${weakest.map(
                  (c) => html`<li><a href="#/s/${subject}/chapters/${c.chapter}">${c.chapter} · ${title.get(c.chapter)}</a> <span class="muted small">${Math.round(c.correct * 100)} %</span></li>`,
                )}</ul>`
            : html`<p class="small muted" style="margin:12px 0 0">Nach den ersten Durchgängen siehst du hier, welche Kapitel noch schwächeln.</p>`}
          <a class="btn btn-ghost btn-block" style="margin-top:12px" href="#/s/${subject}/chapters">Fortschritt nach Kapitel</a>
        </section>
      `,
    );
  };
  draw();

  const offKeys = chipKeys(main);
  const offAct = onAction(main, {
    chip: (el) => {
      if (el.dataset.name === 'source') {
        updateSettings({ sourceFilter: el.dataset.value as SourceFilter });
        draw();
        main.querySelector<HTMLElement>(`[data-testid="chip-source-${el.dataset.value}"]`)?.focus();
      }
    },
    'start-test': (el) => {
      const t = data.tests.get(el.dataset.test!);
      if (!t) return;
      startSession({
        subject,
        title: t.title,
        mode: 'test',
        items: [...t.parts.A.map((qid) => ({ qid, part: 'A' as const })), ...t.parts.B.map((qid) => ({ qid, part: 'B' as const }))],
        feedback: getSettings().mcFeedback,
      });
    },
    'start-errors': () => {
      const ids = errorBoxIds(subject).filter((id) => data.questions.has(id));
      if (!ids.length) return;
      const b = buildSession('errors', data, { source: 'both', ids });
      startSession({ subject, title: b.title, mode: 'errors', items: b.items, feedback: getSettings().mcFeedback });
    },
  });
  return () => {
    offKeys();
    offAct();
  };
}
