import { html, ICONS, mount, onAction, raw } from '../core/dom';
import { loadSubject, SUBJECTS } from '../core/data';
import { newSession, saveSession } from '../core/session';
import { getSettings } from '../core/settings';
import type { Subject } from '../core/types';

export async function renderSubject(main: HTMLElement, subject: Subject): Promise<() => void> {
  const data = await loadSubject(subject);
  const meta = SUBJECTS[subject];
  const originals = [...data.questions.values()].filter((q) => q.source === 'original').length;

  mount(
    main,
    html`
      <h1 class="page-title">${meta.de}</h1>
      <p class="page-lead">${meta.total} · ${data.manifest.chapters.length} Kapitel · ${originals} Originalfragen</p>
      <section class="card" aria-labelledby="tests-h">
        <span class="label" id="tests-h">Original-Mustertests</span>
        <p class="small muted">Exakt wie die veröffentlichten Mustertests: gleiche Fragen, gleiche Reihenfolge.</p>
        <div class="mode-list">
          ${data.manifest.tests.map(
            (t) => html`<button class="mode-item" data-action="start-test" data-test="${t.id}" data-testid="start-${t.id}">
              <span class="mode-ico">${raw(ICONS.exam)}</span>
              <span class="mode-text"><strong>${t.title}</strong><span>${countLabel(data.tests.get(t.id))}</span></span>
              <span class="chev">${raw(ICONS.chevron)}</span>
            </button>`,
          )}
        </div>
      </section>
      <section class="card card-tight">
        <span class="label">Demnächst</span>
        <p class="small muted">Prüfungssimulation mit neuen Fragen, „Nur MC“, „Nur Kurzantworten“, „Nach Kapitel“ und die Fehlerkiste
        folgen in der nächsten Ausbaustufe.</p>
      </section>
    `,
  );

  return onAction(main, {
    'start-test': (el) => {
      const t = data.tests.get(el.dataset.test!);
      if (!t) return;
      const s = newSession({
        subject,
        title: t.title,
        mode: 'test',
        items: [...t.parts.A.map((qid) => ({ qid, part: 'A' as const })), ...t.parts.B.map((qid) => ({ qid, part: 'B' as const }))],
        feedback: getSettings().mcFeedback,
      });
      saveSession(s);
      location.hash = '#/quiz';
    },
  });
}

function countLabel(t: { parts: { A: string[]; B: string[] } } | undefined): string {
  if (!t) return '';
  return `Teil A: ${t.parts.A.length} MC · Teil B: ${t.parts.B.length} Kurzantworten`;
}
