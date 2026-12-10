import { html, ICONS, mount, raw } from '../core/dom';
import { SUBJECTS } from '../core/data';
import { loadSession } from '../core/session';
import type { Subject } from '../core/types';

export function renderHome(main: HTMLElement): void {
  const running = loadSession();
  const subjects: Subject[] = ['biology', 'chemistry'];
  mount(
    main,
    html`
      <h1 class="page-title">Bereit für die Aufnahmeprüfung?</h1>
      <p class="page-lead">Trainiere Biologie und Chemie im Format der Mustertests – auf Englisch, mit Erklärungen auf Deutsch.</p>
      ${running && !running.finishedAt
        ? html`<div class="notice" role="status">
            <strong>Laufender Durchgang:</strong> ${running.title}
            <div class="btn-row" style="margin-top:8px"><a class="btn btn-success" href="#/quiz">Fortsetzen</a></div>
          </div>`
        : ''}
      <div class="subject-grid">
        ${subjects.map(
          (s) => html`<a class="card subject-card" href="#/s/${s}" data-testid="subject-${s}">
            <div class="subject-icon">${raw(ICONS[SUBJECTS[s].icon])}</div>
            <span class="go">${raw(ICONS.chevron)}</span>
            <span class="label">Fach</span>
            <h2>${SUBJECTS[s].de}</h2>
            <p class="muted small">${SUBJECTS[s].total}</p>
          </a>`,
        )}
      </div>
      <div class="card card-tight">
        <span class="label">So funktioniert’s</span>
        <p class="small">Wähle ein Fach und spiele einen Original-Mustertest durch. Teil A sind Multiple-Choice-Fragen, Teil B
        Kurzantworten. Nach jeder Frage siehst du, warum die Antwort stimmt – und warum die anderen nicht.</p>
      </div>
    `,
  );
}
