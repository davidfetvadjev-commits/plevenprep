import { html, type Raw } from '../core/dom';

export interface ChipOption<T extends string | number> {
  value: T;
  label: string;
  hint?: string;
}

/**
 * Auswahl-Chips als Radiogruppe. Klick löst data-action="chip" mit data-name/data-value aus.
 * Pfeiltasten wechseln wie bei Radiobuttons.
 */
export function chips<T extends string | number>(name: string, label: string, options: ChipOption<T>[], current: T): Raw {
  return html`<div class="chips" role="radiogroup" aria-label="${label}" data-chips="${name}">
    ${options.map(
      (o) => html`<button type="button" class="chip" role="radio" aria-checked="${o.value === current}"
        tabindex="${o.value === current ? 0 : -1}" data-action="chip" data-name="${name}" data-value="${String(o.value)}"
        data-testid="chip-${name}-${String(o.value)}">${o.label}${o.hint ? html`<small>${o.hint}</small>` : ''}</button>`,
    )}
  </div>`;
}

/** Pfeiltasten-Navigation für alle Chip-Gruppen im Bereich. */
export function chipKeys(root: HTMLElement): () => void {
  const onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement;
    if (!t.classList.contains('chip') || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault();
    const group = [...(t.parentElement?.querySelectorAll<HTMLElement>('.chip') ?? [])];
    const i = group.indexOf(t) + (e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : -1);
    const next = group[(i + group.length) % group.length];
    next.focus();
    next.click();
  };
  root.addEventListener('keydown', onKey);
  return () => root.removeEventListener('keydown', onKey);
}

/** Fortschrittsbalken „beantwortet“ + „richtig“ für Kapitel und Fächer. */
export function progressBars(answered: number, total: number, correct: number): Raw {
  const a = total ? answered / total : 0;
  return html`<div class="pbar" role="img" aria-label="${answered} von ${total} beantwortet, ${Math.round(correct * 100)} % richtig">
    <div class="pbar-track"><span class="pbar-answered" style="width:${a * 100}%"><span class="pbar-correct" style="width:${correct * 100}%"></span></span></div>
    <div class="pbar-legend small muted"><span>${answered}/${total} beantwortet</span><span>${answered ? `${Math.round(correct * 100)} % richtig` : '–'}</span></div>
  </div>`;
}
