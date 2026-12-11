import { html, mount, onAction } from '../core/dom';
import type { Distribution, SourceFilter } from '../core/blueprint';
import { getProgress, normalizeProgress, replaceProgress, resetProgress } from '../core/progress';
import { saveSession } from '../core/session';
import { DEFAULT_SETTINGS, getSettings, replaceSettings, updateSettings, type Settings } from '../core/settings';
import type { Lang, Subject } from '../core/types';
import { chipKeys, chips } from '../ui/controls';

interface ExportFile {
  app: 'helixa';
  version: 1;
  exportedAt: string;
  progress: ReturnType<typeof getProgress>;
  settings: Settings;
}

const TIMER = [0, 45, 60, 90, 120];

export function renderSettings(main: HTMLElement): () => void {
  let message = '';

  const draw = () => {
    const st = getSettings();
    const p = getProgress();
    const answered = Object.keys(p.stats).length;
    const errors = Object.keys(p.errorBox.biology).length + Object.keys(p.errorBox.chemistry).length;
    mount(
      main,
      html`
        <h1 class="page-title">Einstellungen</h1>
        <section class="card">
          <span class="label">Lernen</span>
          <div class="setting">
            <span class="setting-label">Sprache der Erklärungen</span>
            ${chips('lang', 'Sprache der Erklärungen', [
              { value: 'de', label: 'Deutsch' },
              { value: 'en', label: 'English' },
            ], st.explainLang)}
            <p class="small muted setting-hint">Fragen und Antworten bleiben immer Englisch – wie in der Prüfung.</p>
          </div>
          <div class="setting">
            <span class="setting-label">Auswertung</span>
            ${chips('feedback', 'Zeitpunkt der Auswertung', [
              { value: 'instant', label: 'Sofort' },
              { value: 'end', label: 'Am Ende' },
            ], st.mcFeedback)}
            <p class="small muted setting-hint">„Am Ende“: keine Lösungen während des Durchgangs – wie in der echten Prüfung.</p>
          </div>
          <div class="setting">
            <span class="setting-label">Fragen</span>
            ${chips('source', 'Fragenquelle', [
              { value: 'original', label: 'Original' },
              { value: 'generated', label: 'Neu' },
              { value: 'both', label: 'Beide' },
            ], st.sourceFilter)}
          </div>
        </section>

        <section class="card">
          <span class="label">Prüfungssimulation</span>
          <div class="setting">
            <span class="setting-label">Themenverteilung</span>
            ${chips('distribution', 'Themenverteilung', [
              { value: 'sample', label: 'Wie Mustertests' },
              { value: 'syllabus', label: 'Ganzer Syllabus' },
            ], st.distribution)}
          </div>
          ${(['biology', 'chemistry'] as Subject[]).map(
            (s) => html`<div class="setting">
              <span class="setting-label">Timer ${s === 'biology' ? 'Biologie' : 'Chemie'}</span>
              ${chips(`timer-${s}`, `Timer ${s}`, TIMER.map((m) => ({ value: m, label: m ? `${m} min` : 'Aus' })), st.timerMinutes[s] ?? 0)}
            </div>`,
          )}
          <p class="small muted setting-hint">Die offizielle Prüfungsdauer steht nicht in den Unterlagen.</p>
        </section>

        <section class="card">
          <span class="label">Anzeige</span>
          <div class="setting">
            <span class="setting-label">Hinweis „So funktioniert’s“ auf der Startseite</span>
            ${chips('intro', 'Hinweis So funktioniert’s', [
              { value: 'show', label: 'Anzeigen' },
              { value: 'hide', label: 'Ausblenden' },
            ], st.hideIntro ? 'hide' : 'show')}
          </div>
        </section>

        <section class="card">
          <span class="label">Fortschritt</span>
          <p class="small" style="margin-top:0">${answered} Fragen beantwortet · ${errors} in der Fehlerkiste · ${p.runs.length} Durchgänge.
          Alles wird nur in diesem Browser gespeichert.</p>
          <div class="btn-col">
            <button class="btn btn-primary" data-action="export" data-testid="export">Fortschritt exportieren (JSON)</button>
            <label class="btn btn-ghost file-btn">
              Fortschritt importieren
              <input type="file" accept="application/json,.json" data-testid="import" class="visually-hidden" />
            </label>
            <button class="btn btn-danger" data-action="reset" data-testid="reset">Fortschritt zurücksetzen</button>
          </div>
          ${message ? html`<p class="notice-inline small" role="status" data-testid="settings-msg">${message}</p>` : ''}
        </section>
      `,
    );
  };
  draw();

  const redraw = (focus?: string) => {
    const y = window.scrollY;
    draw();
    window.scrollTo(0, y);
    if (focus) main.querySelector<HTMLElement>(focus)?.focus({ preventScroll: true });
  };

  const onChange = async (e: Event) => {
    const input = e.target as HTMLInputElement;
    if (input.type !== 'file' || !input.files?.[0]) return;
    try {
      const raw = JSON.parse(await input.files[0].text()) as Partial<ExportFile>;
      if (raw.app !== 'helixa') throw new Error('Das ist keine Exportdatei dieser Lernseite.');
      const progress = normalizeProgress(raw.progress);
      if (!confirm('Den aktuellen Fortschritt durch die Datei ersetzen?')) return;
      replaceProgress(progress);
      if (raw.settings) replaceSettings({ ...DEFAULT_SETTINGS, ...raw.settings });
      message = `Importiert: ${Object.keys(progress.stats).length} beantwortete Fragen.`;
    } catch (err) {
      message = `Import fehlgeschlagen: ${(err as Error).message}`;
    }
    redraw('[data-testid="settings-msg"]');
  };
  main.addEventListener('change', onChange);

  const offKeys = chipKeys(main);
  const offAct = onAction(main, {
    chip: (el) => {
      const v = el.dataset.value!;
      const name = el.dataset.name!;
      const st = getSettings();
      if (name === 'lang') updateSettings({ explainLang: v as Lang });
      else if (name === 'feedback') updateSettings({ mcFeedback: v as Settings['mcFeedback'] });
      else if (name === 'source') updateSettings({ sourceFilter: v as SourceFilter });
      else if (name === 'distribution') updateSettings({ distribution: v as Distribution });
      else if (name === 'intro') updateSettings({ hideIntro: v === 'hide' });
      else if (name.startsWith('timer-')) {
        const s = name.slice(6) as Subject;
        updateSettings({ timerMinutes: { ...st.timerMinutes, [s]: Number(v) || null } });
      }
      redraw(`[data-testid="chip-${name}-${v}"]`);
    },
    export: () => {
      const file: ExportFile = {
        app: 'helixa',
        version: 1,
        exportedAt: new Date().toISOString(),
        progress: getProgress(),
        settings: getSettings(),
      };
      const blob = new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `dictis-medicus-fortschritt-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 1000);
      message = 'Export erstellt – die Datei liegt in deinen Downloads.';
      redraw();
    },
    reset: () => {
      if (!confirm('Wirklich den gesamten Fortschritt und die Fehlerkiste löschen? Das lässt sich nicht rückgängig machen.')) return;
      resetProgress();
      saveSession(null);
      message = 'Fortschritt gelöscht.';
      redraw();
    },
  });
  return () => {
    offKeys();
    offAct();
    main.removeEventListener('change', onChange);
  };
}
