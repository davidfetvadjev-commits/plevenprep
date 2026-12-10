import { html, mount, onAction, raw } from '../core/dom';
import { loadMolecules, loadSubject } from '../core/data';
import { renderMarkup } from '../core/markup';
import type { MoleculeInfo } from '../core/types';
import { chipKeys, chips } from '../ui/controls';
import { hydrateMolecules } from '../ui/molecules';

type Entry = MoleculeInfo & { id: string };

const fold = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/ß/g, 'ss');

/**
 * Strukturformeln zum Anschauen und Antippen, nach Kapiteln der organischen Chemie.
 * Moleküle aus den Mustertests fehlen hier absichtlich (Name und Stoffklasse würden Lösungen verraten).
 */
export async function renderMolecules(main: HTMLElement, initialChapter?: string): Promise<() => void> {
  const [index, chem] = await Promise.all([loadMolecules(), loadSubject('chemistry')]);
  const all: Entry[] = [...index]
    .filter((e): e is [string, MoleculeInfo] => e[1].kind === 'molecule' && !e[1].exam)
    .map(([id, m]) => ({ ...m, id }));
  const chapterOrder = chem.manifest.chapters.map((c) => c.id);
  const titleOf = new Map(chem.manifest.chapters.map((c) => [c.id, c.title.de]));
  const chapters = chapterOrder.filter((c) => all.some((m) => m.chapter === c));
  let filter = initialChapter && chapters.includes(initialChapter) ? initialChapter : 'all';
  let query = '';

  mount(
    main,
    html`
      <h1 class="page-title">Strukturformeln</h1>
      <p class="page-lead">Tippe auf einen markierten Teil (z. B. –OH, –COOH, Benzolring), um ihn im Glossar zu sehen. Ein Tipp auf das übrige Molekül zeigt Name, Stoffklasse und Summenformel.</p>
      <section class="card" aria-labelledby="mol-search-l">
        <label class="setting-label" id="mol-search-l" for="mol-search">Molekül suchen</label>
        <input id="mol-search" class="input" type="search" autocomplete="off" spellcheck="false"
          placeholder="z. B. ethanol, Glucose, C3H6O" data-testid="molecule-search" />
        <div class="filter-row mol-filter" data-filter></div>
        <p class="small muted gl-count" role="status" aria-live="polite" data-testid="molecule-count"></p>
      </section>
      <div data-list></div>
    `,
  );
  const listEl = main.querySelector<HTMLElement>('[data-list]')!;
  const filterEl = main.querySelector<HTMLElement>('[data-filter]')!;
  const countEl = main.querySelector<HTMLElement>('[data-testid="molecule-count"]')!;
  const input = main.querySelector<HTMLInputElement>('#mol-search')!;

  // SVGs erst laden, wenn sie in die Nähe des sichtbaren Bereichs kommen
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries)
        if (e.isIntersecting) {
          io.unobserve(e.target);
          void hydrateMolecules(e.target as HTMLElement);
        }
    },
    { rootMargin: '400px 0px' },
  );

  const tile = (m: Entry) =>
    html`<li class="mol-tile" data-mol-info="${m.id}" data-testid="mol-tile-${m.id}">
      <div class="mol-figure"><span class="mol-inline" data-mol="${m.id}"></span></div>
      <div class="mol-tile-name" lang="en">${m.name.en}</div>
      <div class="mol-tile-de small muted" lang="de">${m.name.de} · ${raw(renderMarkup(`$${m.formula}$`, { terms: false }))}</div>
    </li>`;

  const draw = () => {
    filterEl.innerHTML = chips<string>('molch', 'Kapitel', [
      { value: 'all', label: 'Alle', hint: String(all.length) },
      ...chapters.map((c) => ({ value: c, label: titleOf.get(c) ?? c, hint: String(all.filter((m) => m.chapter === c).length) })),
    ], filter).html;
    const q = fold(query.trim()).replace(/\s+/g, ' ');
    const hits = all.filter(
      (m) =>
        (filter === 'all' || m.chapter === filter) &&
        (!q || fold(`${m.name.en} ${m.name.de} ${m.class.de} ${m.class.en}`).includes(q) || fold(m.formula).replace(/\^/g, '') === q.replace(/\s/g, '')),
    );
    countEl.textContent = q ? `${hits.length} Treffer für „${query.trim()}“` : `${hits.length} Moleküle`;
    io.disconnect();
    if (!hits.length) {
      listEl.innerHTML = html`<section class="card"><p class="empty">Kein Molekül gefunden. Versuch es mit dem englischen oder deutschen Namen oder der Summenformel.</p></section>`.html;
      return;
    }
    listEl.innerHTML = html`${chapters
      .filter((c) => hits.some((m) => m.chapter === c))
      .map(
        (c) => html`<section class="card mol-chapter" aria-labelledby="molch-${c}">
          <h2 class="section-title" id="molch-${c}">${c} · ${titleOf.get(c) ?? ''}</h2>
          <ul class="mol-grid">${hits.filter((m) => m.chapter === c).map(tile)}</ul>
        </section>`,
      )}`.html;
    listEl.querySelectorAll('.mol-tile').forEach((el) => io.observe(el));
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
      if (el.dataset.name !== 'molch') return;
      filter = el.dataset.value!;
      draw();
      main.querySelector<HTMLElement>(`[data-testid="chip-molch-${filter}"]`)?.focus({ preventScroll: true });
    },
  });
  return () => {
    io.disconnect();
    offKeys();
    offAct();
    window.clearTimeout(t);
  };
}
