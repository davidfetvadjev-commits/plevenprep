import { etymologySearchText } from '../core/etymology';
import { html, mount, onAction, raw } from '../core/dom';
import { loadGlossary } from '../core/data';
import { plainText, renderMarkup } from '../core/markup';
import type { GlossaryEntry, Subject } from '../core/types';
import { chipKeys, chips } from '../ui/controls';

type Filter = 'all' | Subject;

/** Text für die Suche: klein, ohne Akzente/Umlaut-Punkte, ohne Markup. */
const fold = (s: string) =>
  plainText(s)
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss')
    .replace(/[₀-₉]/g, (d) => String(d.charCodeAt(0) - 0x2080));

export async function renderGlossary(main: HTMLElement, initialFilter?: string): Promise<() => void> {
  const entries = [...(await loadGlossary()).values()];
  const index = entries.map((g) => ({ g, name: fold(`${g.en} ${g.de}`), def: fold(`${g.def.de} ${g.def.en} ${etymologySearchText(g.etym)}`) }));
  let filter: Filter = initialFilter === 'biology' || initialFilter === 'chemistry' ? initialFilter : 'all';
  let query = '';

  const counts = {
    all: entries.length,
    biology: entries.filter((g) => g.subjects.includes('biology')).length,
    chemistry: entries.filter((g) => g.subjects.includes('chemistry')).length,
  };

  mount(
    main,
    html`
      <h1 class="page-title">Glossar</h1>
      <p class="page-lead">Alle Fachbegriffe aus den Prüfungsfragen – englisch wie in der Prüfung, mit Erklärung auf Deutsch und Englisch.</p>
      <section class="card" aria-labelledby="gl-search-l">
        <label class="setting-label" id="gl-search-l" for="gl-search">Begriff suchen</label>
        <input id="gl-search" class="input" type="search" autocomplete="off" spellcheck="false"
          placeholder="z. B. osmosis, Mitose, pH" data-testid="glossary-search" />
        <div class="filter-row gl-filter" data-filter></div>
        <nav class="az" data-az aria-label="Springe zu Buchstabe"></nav>
        <p class="small muted gl-count" role="status" aria-live="polite" data-testid="glossary-count"></p>
      </section>
      <section class="card gl-list" data-list aria-label="Begriffe"></section>
    `,
  );

  const listEl = main.querySelector<HTMLElement>('[data-list]')!;
  const azEl = main.querySelector<HTMLElement>('[data-az]')!;
  const countEl = main.querySelector<HTMLElement>('[data-testid="glossary-count"]')!;
  const filterEl = main.querySelector<HTMLElement>('[data-filter]')!;
  const input = main.querySelector<HTMLInputElement>('#gl-search')!;

  const letterOf = (g: GlossaryEntry) => {
    const c = fold(g.en).charAt(0).toUpperCase();
    return /[A-Z]/.test(c) ? c : '#';
  };

  const item = (g: GlossaryEntry) =>
    html`<li><button type="button" class="gl-item" data-term="${g.id}" data-testid="gl-item-${g.id}">
      <span class="gl-item-text"><span class="gl-item-en" lang="en">${raw(renderMarkup(g.en, { terms: false }))}</span>
      <span class="gl-item-de" lang="de">${raw(renderMarkup(g.de, { terms: false }))}</span></span>
      ${g.subjects.length === 1 ? html`<span class="tag gl-tag">${g.subjects[0] === 'biology' ? 'Bio' : 'Chemie'}</span>` : html`<span class="tag gl-tag">Bio · Chemie</span>`}
    </button></li>`;

  /** Verlauf am rechten Rand zeigt, dass sich die Buchstabenleiste weiterschieben lässt. */
  const updateAzHint = () => {
    azEl.classList.toggle('is-scrollable', azEl.scrollWidth > azEl.clientWidth + 2);
    azEl.classList.toggle('at-end', azEl.scrollLeft + azEl.clientWidth >= azEl.scrollWidth - 2);
  };
  azEl.addEventListener('scroll', updateAzHint, { passive: true });
  window.addEventListener('resize', updateAzHint);

  const draw = () => {
    filterEl.innerHTML = chips<Filter>('glfilter', 'Fach', [
      { value: 'all', label: 'Alle', hint: String(counts.all) },
      { value: 'biology', label: 'Biologie', hint: String(counts.biology) },
      { value: 'chemistry', label: 'Chemie', hint: String(counts.chemistry) },
    ], filter).html;
    const q = fold(query.trim());
    let hits = index.filter((x) => filter === 'all' || x.g.subjects.includes(filter));
    if (q) {
      hits = hits
        .map((x) => ({ x, rank: x.name.split(/\s+/).some((w) => w.startsWith(q)) ? 0 : x.name.includes(q) ? 1 : x.def.includes(q) ? 2 : 3 }))
        .filter((r) => r.rank < 3)
        .sort((a, b) => a.rank - b.rank || a.x.g.en.localeCompare(b.x.g.en))
        .map((r) => r.x);
    }
    countEl.textContent = q ? `${hits.length} Treffer für „${query.trim()}“` : `${hits.length} Begriffe`;

    if (!hits.length) {
      azEl.innerHTML = '';
      listEl.innerHTML = html`<p class="empty">Kein Begriff gefunden. Versuch es mit dem englischen oder deutschen Wort.</p>`.html;
      return;
    }
    if (q) {
      azEl.innerHTML = '';
      listEl.innerHTML = html`<ul class="gl-items">${hits.map((x) => item(x.g))}</ul>`.html;
      return;
    }
    const groups = new Map<string, GlossaryEntry[]>();
    for (const x of hits) {
      const l = letterOf(x.g);
      groups.set(l, [...(groups.get(l) ?? []), x.g]);
    }
    azEl.innerHTML = html`${[...groups.keys()].map(
      (l) => html`<button type="button" class="az-btn" data-action="az" data-letter="${l}" aria-label="Buchstabe ${l}">${l}</button>`,
    )}`.html;
    updateAzHint();
    listEl.innerHTML = html`${[...groups].map(
      ([l, list]) => html`<h2 class="gl-letter" id="gl-letter-${l}" tabindex="-1">${l}</h2><ul class="gl-items">${list.map(item)}</ul>`,
    )}`.html;
  };
  draw();

  let t: number | undefined;
  input.addEventListener('input', () => {
    window.clearTimeout(t);
    t = window.setTimeout(() => {
      query = input.value;
      draw();
    }, 80);
  });

  const offKeys = chipKeys(main);
  const offAct = onAction(main, {
    chip: (el) => {
      if (el.dataset.name !== 'glfilter') return;
      filter = el.dataset.value as Filter;
      draw();
      main.querySelector<HTMLElement>(`[data-testid="chip-glfilter-${filter}"]`)?.focus({ preventScroll: true });
    },
    az: (el) => {
      const h = document.getElementById(`gl-letter-${el.dataset.letter}`);
      if (!h) return;
      const top = h.getBoundingClientRect().top + window.scrollY - 76;
      // sofort springen: weiches Scrollen über eine lange Liste dauert zu lange und verwirrt
      window.scrollTo({ top, behavior: 'auto' });
      h.focus({ preventScroll: true });
    },
  });
  return () => {
    offKeys();
    offAct();
    window.clearTimeout(t);
    window.removeEventListener('resize', updateAzHint);
  };
}
