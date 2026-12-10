import { html, ICONS, mount, onAction, raw, type Raw } from '../core/dom';
import { loadSubject } from '../core/data';
import { renderMarkup } from '../core/markup';
import { scoreShort } from '../core/normalize';
import { finishSession } from '../core/finish';
import { counter, loadSession, needsPartBreak, saveSession, scoreMc, type Session } from '../core/session';
import { getSettings, updateSettings } from '../core/settings';
import type { AnswerRecord, OptionId, Question, Score } from '../core/types';
import { explainBlock, optionLabel } from '../ui/explain';
import { hydrateMolecules } from '../ui/molecules';

/** Entwürfe für Kurzantworten, die noch nicht geprüft wurden (überleben Re-Renders). */
const drafts = new Map<string, string[]>();

export async function renderQuiz(main: HTMLElement): Promise<(() => void) | void> {
  const loaded = loadSession();
  if (!loaded) {
    location.hash = '#/';
    return;
  }
  const s: Session = loaded;
  if (s.finishedAt) {
    location.hash = '#/result';
    return;
  }
  const data = await loadSubject(s.subject);
  const qOf = (i: number) => data.questions.get(s.items[i].qid)!;

  const persist = () => saveSession(s);
  const endMode = s.feedback === 'end';

  /** „Am Ende“: Eingaben einer Kurzantwort beim Verlassen der Frage still speichern (ohne Lösung). */
  function stashShort(): void {
    const q = qOf(s.index);
    if (q.type !== 'short') return;
    const rec = s.answers[q.id];
    if (!endMode) {
      if (!rec) drafts.set(q.id, readFields());
      return;
    }
    if (!main.querySelector('[data-field]')) return;
    const vals = readFields();
    if (!vals.some((v) => v.trim())) {
      delete s.answers[q.id];
      return;
    }
    if (q.short!.mode === 'self') s.answers[q.id] = { qid: q.id, text: vals, score: 0, self: true, pending: true };
    else {
      const sc = scoreShort(q, vals);
      s.answers[q.id] = { qid: q.id, text: vals, score: sc, auto: sc };
    }
  }

  function finish(timeUp = false): void {
    stashShort();
    finishSession(s, data.questions, { timeUp });
    location.hash = '#/result';
  }

  // Timer
  let tick: number | undefined;
  const fmtTime = (ms: number) => {
    const t = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(t / 3600);
    const m = Math.floor((t % 3600) / 60);
    const sec = t % 60;
    return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(sec).padStart(2, '0')}`;
  };
  if (s.deadline) {
    tick = window.setInterval(() => {
      const left = s.deadline! - Date.now();
      const el = main.querySelector<HTMLElement>('[data-testid="timer"]');
      if (el) {
        el.textContent = fmtTime(left);
        el.classList.toggle('is-low', left < 5 * 60_000);
      }
      if (left <= 0) {
        window.clearInterval(tick);
        finish(true);
      }
    }, 1000);
    if (s.deadline - Date.now() <= 0) {
      finish(true);
      return;
    }
  }

  function render(focusTop = false): void {
    if (needsPartBreak(s)) {
      mount(main, partBreak());
      main.querySelector<HTMLElement>('[data-action="continue-b"]')?.focus();
      return;
    }
    const q = qOf(s.index);
    mount(main, questionView(q));
    hydrateMolecules(main);
    if (focusTop) {
      window.scrollTo(0, 0);
      main.querySelector<HTMLElement>('.q-stem')?.focus({ preventScroll: true });
    }
  }

  // ---------- Teile der Ansicht ----------

  function top(): Raw {
    const c = counter(s);
    const total = s.items.length;
    const aCount = s.items.filter((i) => i.part === 'A').length;
    const done = s.index + (s.answers[s.items[s.index].qid] ? 1 : 0);
    const aDone = Math.min(done, aCount);
    const bDone = Math.max(0, done - aCount);
    const partName = c.part === 'A' ? 'Teil A · Multiple Choice' : 'Teil B · Kurzantworten';
    return html`<div class="quiz-top">
      <div class="quiz-meta">
        <button class="icon-btn" data-action="pause" aria-label="Pausieren und zurück zur Fachübersicht">${raw(ICONS.close)}</button>
        <span class="quiz-part">${partName}</span>
        <span class="quiz-right">
          <span class="quiz-counter" data-testid="counter" aria-label="Frage ${c.n} von ${c.of} in Teil ${c.part}">${c.part} ${c.n}/${c.of}</span>
          ${s.deadline
            ? html`<span class="quiz-timer" role="timer" aria-label="verbleibende Zeit" data-testid="timer">${fmtTime(s.deadline - Date.now())}</span>`
            : ''}
        </span>
      </div>
      <div class="progress" role="progressbar" aria-valuemin="0" aria-valuemax="${total}" aria-valuenow="${done}" aria-label="Fortschritt">
        <span style="width:${(aDone / total) * 100}%"></span><span class="seg-b" style="width:${(bDone / total) * 100}%"></span>
      </div>
    </div>`;
  }

  function partBreak(): Raw {
    const b = s.items.filter((i) => i.part === 'B').length;
    return html`${top()}
      <div class="card part-break">
        <div class="big">B</div>
        <span class="label">Teilwechsel</span>
        <h2>Teil A geschafft!</h2>
        <p class="muted">Jetzt folgt <strong>Teil B: ${b} Kurzantworten</strong>. Schreib deine Antwort in das Feld – auf Englisch, wie in der Prüfung.</p>
        <div class="btn-row" style="margin-top:20px">
          <button class="btn btn-ghost" data-action="back">Zurück</button>
          <button class="btn btn-success" data-action="continue-b" data-testid="continue-b">Weiter zu Teil B</button>
        </div>
      </div>`;
  }

  function questionView(q: Question): Raw {
    const rec = s.answers[q.id];
    const lang = getSettings().explainLang;
    const instant = s.feedback === 'instant';
    const isLast = s.index === s.items.length - 1;
    const c = counter(s);

    let body: Raw;
    let primary: Raw;
    // Name/Formel eines Moleküls erst nach dem Beantworten (sonst Lösungshinweis)
    let revealed = false;
    if (q.type === 'short') {
      const checked = !endMode && !!rec;
      revealed = checked;
      const vals = rec?.text ?? drafts.get(q.id) ?? [];
      body = html`<div class="short">
        ${q.short!.fields.map(
          (f, i) => html`<div class="field">
            <label for="f-${i}">${f.label ?? 'Your answer'}</label>
            ${q.short!.mode === 'self'
              ? html`<textarea class="input" id="f-${i}" data-field="${i}" rows="3" ${checked ? 'readonly' : ''} autocomplete="off" autocapitalize="off" spellcheck="false">${vals[i] ?? ''}</textarea>`
              : html`<input class="input" id="f-${i}" data-field="${i}" value="${vals[i] ?? ''}" ${checked ? 'readonly' : ''} autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="done" />`}
          </div>`,
        )}
        ${checked && rec ? html`${explainBlock(q, rec, lang)}${selfRate(rec)}` : ''}
        ${endMode ? html`<p class="small muted" style="margin:8px 0 0">Die Lösung siehst du in der Auswertung am Ende.</p>` : ''}
      </div>`;
      if (endMode) primary = nextBtn(isLast, false);
      else if (!checked) primary = html`<button class="btn btn-primary" data-action="check" data-testid="check">${q.short!.mode === 'self' ? 'Lösung zeigen' : 'Prüfen'}</button>`;
      else primary = nextBtn(isLast, !!rec!.pending);
    } else {
      const locked = instant && !!rec;
      revealed = locked;
      body = html`${q.statements
        ? html`<ul class="q-statements">${q.statements.map((st) => html`<li><b>${st.label})</b><span>${raw(renderMarkup(st.text))}</span></li>`)}</ul>`
        : ''}
        <div class="options" role="radiogroup" aria-label="Antwortmöglichkeiten">
          ${q.options!.map((o) => {
            const chosen = rec?.choice === o.id;
            let cls = '';
            let mark = '';
            if (locked) {
              if (o.id === q.answer) {
                cls = 'is-correct';
                mark = chosen ? '✓ deine Antwort' : '✓ richtig';
              } else if (chosen) {
                cls = 'is-wrong';
                mark = '✗ deine Antwort';
              }
            }
            return html`<div class="option ${cls}" role="radio" tabindex="0" aria-checked="${chosen}" ${locked ? raw('aria-disabled="true"') : ''}
              data-action="choose" data-opt="${o.id}" data-testid="opt-${o.id}">
              <span class="letter" aria-hidden="true">${optionLabel(q.subject, o.id)}</span>
              <span class="opt-text">${raw(renderMarkup(o.text))}</span>
              ${mark ? html`<span class="mark">${mark}</span>` : ''}
            </div>`;
          })}
        </div>
        ${locked ? explainBlock(q, rec, lang) : ''}`;
      primary = nextBtn(isLast, false, !rec);
    }

    return html`${top()}
      ${s.note && s.index === 0 ? html`<div class="notice" role="status">${s.note}</div>` : ''}
      <article class="card q-card" aria-labelledby="q-stem" ${revealed ? '' : raw('data-mol-locked')}>
        <div class="q-num">
          <span class="label">${c.part === 'A' ? 'Frage' : 'Aufgabe'} ${c.n}</span>
          <span class="q-tags">
            ${q.source === 'original' && q.origin ? html`<span class="tag">Original · Test ${q.origin.test}</span>` : html`<span class="tag">Neu</span>`}
          </span>
        </div>
        <div class="q-stem" id="q-stem" tabindex="-1">${raw(renderMarkup(q.stem))}</div>
        ${q.media?.scheme || q.media?.molecule
          ? html`<figure class="q-figure" data-mol="${q.media.scheme ?? q.media.molecule}" role="img" aria-label="Abbildung zur Frage"></figure>`
          : ''}
        ${body}
      </article>
      <div class="quiz-actions">
        <button class="btn btn-ghost" data-action="back" ${s.index === 0 ? 'disabled' : ''} aria-label="Vorherige Frage">${raw(ICONS.back)}</button>
        ${primary}
      </div>`;
  }

  function nextBtn(isLast: boolean, blocked: boolean, unanswered = false): Raw {
    if (isLast)
      return html`<button class="btn btn-success" data-action="finish" data-testid="finish" ${blocked ? 'disabled' : ''}>Auswerten</button>`;
    return html`<button class="btn ${unanswered ? 'btn-ghost' : 'btn-success'}" data-action="next" data-testid="next" ${blocked ? 'disabled' : ''}>
      ${unanswered ? 'Überspringen' : 'Weiter'}</button>`;
  }

  function selfRate(rec: AnswerRecord): Raw {
    const opts: [Score, string, string][] = [
      [1, 'richtig', 'btn-success'],
      [0.5, 'teilweise', 'btn-partial'],
      [0, 'falsch', 'btn-danger'],
    ];
    return html`<div style="margin-top:12px">
      <p class="small muted" style="margin:0">${rec.pending
        ? 'Vergleiche mit der Musterlösung und bewerte dich selbst:'
        : rec.self
          ? 'Selbst bewertet – du kannst die Bewertung ändern:'
          : 'Automatisch bewertet – stimmt etwas nicht? Korrigiere hier:'}</p>
      <div class="self-rate" role="group" aria-label="Selbstbewertung">
        ${opts.map(
          ([v, label, cls]) => html`<button class="btn ${cls}" data-action="rate" data-score="${v}" data-testid="rate-${label}"
            aria-pressed="${!rec.pending && rec.score === v}">${label}</button>`,
        )}
      </div>
    </div>`;
  }

  // ---------- Aktionen ----------

  function readFields(): string[] {
    return [...main.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>('[data-field]')].map((el) => el.value);
  }

  function choose(opt: OptionId): void {
    const q = qOf(s.index);
    if (s.feedback === 'instant' && s.answers[q.id]) return;
    s.answers[q.id] = { qid: q.id, choice: opt, score: scoreMc(q, opt) };
    persist();
    const y = window.scrollY;
    render();
    window.scrollTo(0, y);
    if (s.feedback === 'instant') {
      const fb = main.querySelector<HTMLElement>('.feedback');
      fb?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    } else {
      main.querySelector<HTMLElement>(`[data-opt="${opt}"]`)?.focus({ preventScroll: true });
    }
  }

  function go(delta: number): void {
    stashShort();
    s.index = Math.max(0, Math.min(s.items.length - 1, s.index + delta));
    persist();
    render(true);
  }

  const off = onAction(main, {
    choose: (el, ev) => {
      // Ein Tipp auf einen Glossarbegriff oder ein Molekülteil wählt NIE eine Antwort.
      if ((ev.target as HTMLElement).closest('[data-term],[data-fg]')) return;
      choose(el.dataset.opt as OptionId);
    },
    next: () => go(1),
    back: () => {
      if (needsPartBreak(s)) {
        s.index -= 1;
        persist();
        render(true);
      } else go(-1);
    },
    'continue-b': () => {
      s.breakSeen = true;
      persist();
      render(true);
    },
    check: () => {
      const q = qOf(s.index);
      const vals = readFields();
      drafts.delete(q.id);
      if (q.short!.mode === 'self') {
        s.answers[q.id] = { qid: q.id, text: vals, score: 0, self: true, pending: true };
      } else {
        const sc = scoreShort(q, vals);
        s.answers[q.id] = { qid: q.id, text: vals, score: sc, auto: sc };
      }
      persist();
      render();
      main.querySelector('.feedback')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    },
    rate: (el) => {
      const q = qOf(s.index);
      const rec = s.answers[q.id];
      if (!rec) return;
      rec.score = Number(el.dataset.score) as Score;
      rec.self = true;
      rec.pending = false;
      persist();
      const y = window.scrollY;
      render();
      window.scrollTo(0, y);
    },
    'toggle-lang': () => {
      updateSettings({ explainLang: getSettings().explainLang === 'de' ? 'en' : 'de' });
      const y = window.scrollY;
      render();
      window.scrollTo(0, y);
    },
    finish: () => {
      stashShort();
      const open = s.items.filter((i) => !s.answers[i.qid]).length;
      if (open > 0 && !confirm(`${open} Frage(n) sind noch unbeantwortet und zählen als falsch. Trotzdem auswerten?`)) return;
      finish();
    },
    pause: () => {
      stashShort();
      persist();
      location.hash = `#/s/${s.subject}`;
    },
  });

  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (t.classList.contains('option')) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        choose(t.dataset.opt as OptionId);
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const all = [...main.querySelectorAll<HTMLElement>('.option')];
        const i = all.indexOf(t) + (e.key === 'ArrowDown' ? 1 : -1);
        all[(i + all.length) % all.length]?.focus();
      }
    } else if (e.key === 'Enter' && t.matches('input[data-field]')) {
      e.preventDefault();
      main.querySelector<HTMLElement>('[data-action="check"], [data-action="next"], [data-action="finish"]')?.click();
    }
  };
  main.addEventListener('keydown', onKey);

  render(true);
  return () => {
    off();
    main.removeEventListener('keydown', onKey);
    if (tick) window.clearInterval(tick);
  };
}
