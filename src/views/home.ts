import { html, ICONS, mount, raw } from '../core/dom';
import { loadSubject, SUBJECTS } from '../core/data';
import { errorBoxIds, subjectProgress } from '../core/progress';
import { loadSession } from '../core/session';
import type { Subject } from '../core/types';
import { progressBars } from '../ui/controls';

export async function renderHome(main: HTMLElement): Promise<void> {
  const running = loadSession();
  const subjects: Subject[] = ['biology', 'chemistry'];
  const loaded = await Promise.all(subjects.map((s) => loadSubject(s).catch(() => null)));
  mount(
    main,
    html`
      <h1 class="page-title">Bereit für die Aufnahmeprüfung?</h1>
      <p class="page-lead">Trainiere Biologie und Chemie im Format der Mustertests – auf Englisch, mit Erklärungen auf Deutsch.</p>
      ${running && !running.finishedAt
        ? html`<div class="notice" role="status">
            <strong>Laufender Durchgang:</strong> ${SUBJECTS[running.subject].de} · ${running.title}
            <div class="btn-row" style="margin-top:8px"><a class="btn btn-success" href="#/quiz">Fortsetzen</a></div>
          </div>`
        : ''}
      <div class="subject-grid">
        ${subjects.map((s, i) => {
          const data = loaded[i];
          const prog = data ? subjectProgress(data.questions.values()) : null;
          const box = data ? errorBoxIds(s).filter((id) => data.questions.has(id)).length : 0;
          return html`<a class="card subject-card" href="#/s/${s}" data-testid="subject-${s}">
            <div class="subject-icon">${raw(ICONS[SUBJECTS[s].icon])}</div>
            <span class="go">${raw(ICONS.chevron)}</span>
            <span class="label">Fach</span>
            <h2>${SUBJECTS[s].de}</h2>
            <p class="muted small">${SUBJECTS[s].total}</p>
            ${prog ? progressBars(prog.answered, prog.total, prog.correct) : ''}
            ${box ? html`<p class="small box-pill" data-testid="box-${s}">${raw(ICONS.box)} Fehlerkiste: ${box}</p>` : ''}
          </a>`;
        })}
      </div>
      <div class="card card-tight">
        <span class="label">So funktioniert’s</span>
        <p class="small">Wähle ein Fach: Prüfungssimulation, nur Multiple Choice, nur Kurzantworten, einzelne Kapitel oder einen
        Original-Mustertest. Nach jeder Frage siehst du, warum die Antwort stimmt – und warum die anderen nicht. Falsch
        beantwortete Fragen landen in der Fehlerkiste, bis du sie zweimal in Folge richtig hast.</p>
      </div>
    `,
  );
}
