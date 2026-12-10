import { html, mount, onAction, type Raw } from '../core/dom';
import { filterSource, type Distribution, type SourceFilter } from '../core/blueprint';
import { loadSubject, SUBJECTS } from '../core/data';
import { buildSession, type BuildOptions } from '../core/modes';
import { chapterProgress } from '../core/progress';
import { startSession } from '../core/session';
import { getSettings, updateSettings, type Settings } from '../core/settings';
import type { Part, Subject } from '../core/types';
import { chipKeys, chips, progressBars } from '../ui/controls';
import { SOURCE_OPTIONS } from './subject';

export type SetupMode = 'exam' | 'mc' | 'short' | 'chapters';

const TIMER_OPTIONS = [0, 45, 60, 90, 120];

export async function renderSetup(main: HTMLElement, subject: Subject, mode: SetupMode, preselect?: string): Promise<() => void> {
  const data = await loadSubject(subject);
  const all = [...data.questions.values()];
  const counts: Record<SourceFilter, number> = {
    original: all.filter((q) => q.source === 'original').length,
    generated: all.filter((q) => q.source === 'generated').length,
    both: all.length,
  };
  const meta = SUBJECTS[subject];

  // lokaler Zustand der Seite
  let count = mode === 'mc' ? 20 : mode === 'short' ? 5 : 20;
  let parts: Part[] = ['A', 'B'];
  const selected = new Set<string>((preselect ?? '').split(',').filter((id) => data.manifest.chapters.some((c) => c.id === id)));

  const options = (): BuildOptions => {
    const st = getSettings();
    return {
      source: st.sourceFilter,
      distribution: st.distribution,
      count: count || undefined,
      chapters: [...selected],
      parts,
    };
  };

  const common = (st: Settings): Raw => html`
    <div class="setting">
      <span class="setting-label">Fragen</span>
      ${chips('source', 'Fragenquelle', SOURCE_OPTIONS(counts), st.sourceFilter)}
    </div>
    <div class="setting">
      <span class="setting-label">Auswertung</span>
      ${chips('feedback', 'Zeitpunkt der Auswertung', [
        { value: 'instant', label: 'Sofort' },
        { value: 'end', label: 'Am Ende' },
      ], st.mcFeedback)}
    </div>`;

  const draw = () => {
    const st = getSettings();
    const pool = filterSource(all, st.sourceFilter);
    let body: Raw;
    let startLabel = 'Starten';
    let available = 0;

    if (mode === 'exam') {
      const preview = buildSession('exam', data, { ...options(), seed: 1 });
      available = preview.items.length;
      body = html`
        <section class="card">
          <span class="label">Aufbau</span>
          <p class="small" style="margin-top:0">Aufbau wie ein echter Test: <strong>${meta.total}</strong>, Fragen nach der
          Themenverteilung der Mustertests gezogen, Teil A in Syllabus-Reihenfolge.</p>
          <div class="setting">
            <span class="setting-label">Themenverteilung</span>
            ${chips('distribution', 'Themenverteilung', [
              { value: 'sample', label: 'Wie Mustertests' },
              { value: 'syllabus', label: 'Ganzer Syllabus' },
            ], st.distribution)}
            <p class="small muted setting-hint">${st.distribution === 'sample'
              ? 'Gewichtet wie in den veröffentlichten Tests.'
              : 'Einige Plätze gehen an Kapitel, die in den Mustertests nie vorkamen (z. B. Fortpflanzung, Sinne, Viren / Kolloide, Komplexe).'}</p>
          </div>
          ${common(st)}
          <div class="setting">
            <span class="setting-label">Timer</span>
            ${chips('timer', 'Timer in Minuten', TIMER_OPTIONS.map((m) => ({ value: m, label: m ? `${m} min` : 'Aus' })), st.timerMinutes[subject] ?? 0)}
            <p class="small muted setting-hint">Die offizielle Prüfungsdauer steht nicht in den Unterlagen – wähle sie selbst.</p>
          </div>
          ${preview.note ? html`<p class="notice-inline small" role="status">${preview.note}</p>` : ''}
        </section>`;
      startLabel = 'Simulation starten';
    } else if (mode === 'mc' || mode === 'short') {
      const part: Part = mode === 'mc' ? 'A' : 'B';
      const n = pool.filter((q) => q.part === part).length;
      available = count ? Math.min(count, n) : n;
      const steps = mode === 'mc' ? [10, 20, 40] : [5, 10, 20];
      body = html`
        <section class="card">
          <span class="label">Optionen</span>
          <p class="small" style="margin-top:0">${n} ${mode === 'mc' ? 'Fragen' : 'Aufgaben'} im Pool, zufällig gemischt aus allen Kapiteln.</p>
          <div class="setting">
            <span class="setting-label">Anzahl</span>
            ${chips('count', 'Anzahl Fragen', [...steps.map((v) => ({ value: v, label: String(v) })), { value: 0, label: `Alle (${n})` }], count)}
          </div>
          ${common(st)}
        </section>`;
      startLabel = `${available} ${mode === 'mc' ? 'Fragen' : 'Aufgaben'} starten`;
    } else {
      const prog = chapterProgress(all);
      const inPool = (ch: string, p: Part) => pool.filter((q) => q.chapter === ch && q.part === p).length;
      const selPool = pool.filter((q) => selected.has(q.chapter) && parts.includes(q.part)).length;
      available = count ? Math.min(count, selPool) : selPool;
      const sections = subject === 'chemistry'
        ? [
            { title: 'Allgemeine Chemie', list: data.manifest.chapters.filter((c) => c.section === 'general') },
            { title: 'Organische Chemie', list: data.manifest.chapters.filter((c) => c.section === 'organic') },
          ]
        : [{ title: '', list: data.manifest.chapters }];
      body = html`
        <section class="card">
          <span class="label">Optionen</span>
          <div class="setting">
            <span class="setting-label">Fragetyp</span>
            ${chips('parts', 'Fragetyp', [
              { value: 'AB', label: 'Beides' },
              { value: 'A', label: 'Nur MC' },
              { value: 'B', label: 'Nur Kurzantworten' },
            ], parts.join(''))}
          </div>
          <div class="setting">
            <span class="setting-label">Anzahl</span>
            ${chips('count', 'Anzahl Fragen', [
              { value: 10, label: '10' },
              { value: 20, label: '20' },
              { value: 40, label: '40' },
              { value: 0, label: 'Alle' },
            ], count)}
          </div>
          ${common(st)}
        </section>
        <section class="card">
          <div class="row-between">
            <span class="label">Kapitel wählen</span>
            <span class="btn-row-inline">
              <button class="btn btn-ghost btn-small" data-action="select-all">Alle</button>
              <button class="btn btn-ghost btn-small" data-action="select-none">Keine</button>
            </span>
          </div>
          ${sections.map(
            (sec) => html`${sec.title ? html`<h2 class="section-title">${sec.title}</h2>` : ''}
              <ul class="chapter-list">
                ${sec.list.map((c) => {
                  const pr = prog.get(c.id) ?? { answered: 0, total: 0, correct: 0 };
                  const mcN = inPool(c.id, 'A');
                  const saN = inPool(c.id, 'B');
                  return html`<li>
                    <label class="chapter-row ${mcN + saN === 0 ? 'is-empty' : ''}">
                      <input type="checkbox" data-chapter="${c.id}" ${selected.has(c.id) ? 'checked' : ''} ${mcN + saN === 0 ? 'disabled' : ''} />
                      <span class="chapter-text">
                        <strong>${c.id} · ${c.title.de}</strong>
                        <span class="small muted">${mcN} MC · ${saN} KA${mcN + saN === 0 ? ' – noch keine Fragen' : ''}</span>
                        ${pr.answered ? progressBars(pr.answered, pr.total, pr.correct) : ''}
                      </span>
                    </label>
                  </li>`;
                })}
              </ul>`,
          )}
        </section>`;
      startLabel = selected.size ? `${available} Fragen starten` : 'Kapitel wählen';
    }

    mount(
      main,
      html`
        <a class="back-link" href="#/s/${subject}">← ${meta.de}</a>
        <h1 class="page-title">${mode === 'exam' ? 'Prüfungssimulation' : mode === 'mc' ? 'Nur Multiple Choice' : mode === 'short' ? 'Nur Kurzantworten' : 'Nach Kapitel'}</h1>
        ${body}
        <div class="sticky-start">
          <button class="btn btn-success btn-block" data-action="start" data-testid="start" ${available === 0 ? 'disabled' : ''}>${startLabel}</button>
        </div>
      `,
    );
  };
  draw();

  const keep = (fn: () => void) => (el: HTMLElement) => {
    const y = window.scrollY;
    fn();
    draw();
    window.scrollTo(0, y);
    main.querySelector<HTMLElement>(`[data-testid="chip-${el.dataset.name}-${el.dataset.value}"]`)?.focus({ preventScroll: true });
  };

  const onChange = (e: Event) => {
    const t = e.target as HTMLInputElement;
    if (!t.dataset.chapter) return;
    if (t.checked) selected.add(t.dataset.chapter);
    else selected.delete(t.dataset.chapter);
    const y = window.scrollY;
    draw();
    window.scrollTo(0, y);
    main.querySelector<HTMLInputElement>(`[data-chapter="${t.dataset.chapter}"]`)?.focus({ preventScroll: true });
  };
  main.addEventListener('change', onChange);

  const offKeys = chipKeys(main);
  const offAct = onAction(main, {
    chip: (el) =>
      keep(() => {
        const v = el.dataset.value!;
        switch (el.dataset.name) {
          case 'source':
            updateSettings({ sourceFilter: v as SourceFilter });
            break;
          case 'feedback':
            updateSettings({ mcFeedback: v as Settings['mcFeedback'] });
            break;
          case 'distribution':
            updateSettings({ distribution: v as Distribution });
            break;
          case 'timer': {
            const st = getSettings();
            updateSettings({ timerMinutes: { ...st.timerMinutes, [subject]: Number(v) || null } });
            break;
          }
          case 'count':
            count = Number(v);
            break;
          case 'parts':
            parts = v.split('') as Part[];
            break;
        }
      })(el),
    'select-all': () => {
      const pool = filterSource(all, getSettings().sourceFilter);
      for (const c of data.manifest.chapters) if (pool.some((q) => q.chapter === c.id)) selected.add(c.id);
      draw();
    },
    'select-none': () => {
      selected.clear();
      draw();
    },
    start: () => {
      const st = getSettings();
      const builtMode = mode === 'chapters' ? 'chapter' : mode;
      const b = buildSession(builtMode, data, options());
      if (!b.items.length) return;
      startSession({
        subject,
        title: b.title,
        mode: builtMode,
        items: b.items,
        feedback: st.mcFeedback,
        note: b.note,
        ...(mode === 'exam' && st.timerMinutes[subject] ? { timerMinutes: st.timerMinutes[subject]! } : {}),
      });
    },
  });
  return () => {
    offKeys();
    offAct();
    main.removeEventListener('change', onChange);
  };
}
