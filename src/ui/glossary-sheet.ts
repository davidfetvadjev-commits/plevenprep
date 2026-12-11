import { esc, ICONS } from '../core/dom';
import { chapterSubject, isSubject, loadGlossary, loadMolecules, loadSubject, SUBJECTS } from '../core/data';
import { renderEtymology } from '../core/etymology';
import { renderMarkup } from '../core/markup';
import { loadSession } from '../core/session';
import { getSettings } from '../core/settings';
import type { GlossaryEntry, Lang, MoleculeInfo, Subject } from '../core/types';
import { hydrateMolecules, moleculeInfoAllowed } from './molecules';

/**
 * Glossar-Fenster: Bottom Sheet auf dem Handy, Popover neben dem Begriff auf größeren Bildschirmen.
 * Öffnet sich bei Klick/Enter/Leertaste auf ein Element mit data-term – überall in der App.
 * Ein Tipp auf einen Begriff wählt nie eine Antwort aus (siehe quiz.ts: choose ignoriert [data-term]).
 *
 * Dasselbe Fenster zeigt auch Moleküle (Name, Stoffklasse, Summenformel, antippbare Teile):
 * Tipp auf ein ganzes Molekül [data-mol-info] – in einer Frage erst nach dem Beantworten.
 * Im Verlauf (Zurück-Knopf) stehen Begriffe als ID, Moleküle als „mol:ID“.
 */

const DESKTOP = '(min-width: 768px)';
let host: HTMLElement | null = null;
let sheet: HTMLElement | null = null;
let opener: Element | null = null;
let stack: string[] = [];
let lang: Lang = 'de';
let openToken = 0;

export function initGlossarySheet(): void {
  host = document.createElement('div');
  host.className = 'gl-host';
  host.hidden = true;
  host.innerHTML = `<div class="gl-backdrop" data-gl-close></div>
    <section class="gl-sheet" role="dialog" aria-modal="true" aria-labelledby="gl-title" aria-describedby="gl-def" tabindex="-1" data-testid="glossary-sheet"></section>`;
  document.body.append(host);
  sheet = host.querySelector<HTMLElement>('.gl-sheet');

  document.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-gl-close]')) return close(true);
    if (t.closest('[data-gl-back]')) {
      stack.pop();
      return void show(stack[stack.length - 1]);
    }
    if (t.closest('[data-gl-lang]')) {
      lang = lang === 'de' ? 'en' : 'de';
      return void show(stack[stack.length - 1]);
    }
    const term = t.closest<HTMLElement>('[data-term]');
    if (term) {
      e.preventDefault();
      return open(term.getAttribute('data-term')!, term);
    }
    const mol = t.closest('[data-mol-info]');
    if (mol && moleculeInfoAllowed(mol)) {
      e.preventDefault();
      openKey(`mol:${mol.getAttribute('data-mol-info')}`, mol);
    }
  });

  document.addEventListener('keydown', (e) => {
    const t = e.target as HTMLElement;
    if (!host!.hidden) {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        return close(true);
      }
      if (e.key === 'Tab') trapFocus(e);
    }
    if (e.key !== 'Enter' && e.key !== ' ') return;
    // Begriffe im Text und Molekülteile (SVG-Gruppen); echte Buttons lösen selbst einen Klick aus
    if (t.matches('[data-term]:not(button):not(a)')) {
      e.preventDefault();
      e.stopPropagation();
      open(t.getAttribute('data-term')!, t);
    } else if (t.matches('[data-mol-info][tabindex]') && moleculeInfoAllowed(t)) {
      e.preventDefault();
      e.stopPropagation();
      openKey(`mol:${t.getAttribute('data-mol-info')}`, t);
    }
  });

  // Seitenwechsel (z. B. „Mehr Fragen“) schließt das Fenster
  window.addEventListener('hashchange', () => close(false));
  matchMedia(DESKTOP).addEventListener('change', () => !host!.hidden && place());
  window.addEventListener('resize', () => !host!.hidden && place());
  initSwipe();
}

/** Öffnet das Glossar für einen Begriff. Innerhalb des Fensters (verwandte Begriffe) wird geblättert. */
export function open(id: string, from?: Element): void {
  openKey(id, from);
}

function openKey(key: string, from?: Element): void {
  if (!host || !sheet) return;
  const inside = from ? sheet.contains(from) : false;
  if (host.hidden || !inside) {
    opener?.classList.remove('is-active');
    opener = from ?? document.activeElement;
    // angetippte Gruppe im Molekül bleibt markiert, solange das Fenster offen ist
    if (opener?.matches('.fg')) opener.classList.add('is-active');
    stack = [key];
    lang = getSettings().explainLang;
  } else if (stack[stack.length - 1] !== key) stack.push(key);
  void show(key);
}

export function isOpen(): boolean {
  return !!host && !host.hidden;
}

function contextSubject(): Subject | null {
  const m = /^#\/s\/(\w+)/.exec(location.hash);
  if (m && isSubject(m[1])) return m[1];
  if (/^#\/(quiz|result)/.test(location.hash)) return loadSession()?.subject ?? null;
  const g = /^#\/glossary\/(\w+)/.exec(location.hash);
  if (g && isSubject(g[1])) return g[1];
  return null;
}

async function show(key: string): Promise<void> {
  if (!host || !sheet) return;
  const token = ++openToken;
  const [glossary, molecules] = await Promise.all([loadGlossary().catch(() => null), loadMolecules().catch(() => null)]);
  if (token !== openToken) return;
  const isMol = key.startsWith('mol:');
  const id = isMol ? key.slice(4) : key;
  const g = isMol ? undefined : glossary?.get(id);
  const m = isMol ? molecules?.get(id) : undefined;
  if (m?.kind === 'molecule') {
    const meta = await loadSubject('chemistry').catch(() => null);
    if (token !== openToken) return;
    const title = meta?.manifest.chapters.find((c) => c.id === m.chapter)?.title.de ?? '';
    sheet.innerHTML = renderMolecule(id, m, title);
  } else if (!g) {
    sheet.innerHTML = `<header class="gl-head"><div class="gl-titles"><h2 id="gl-title">${esc(id.replace(/-/g, ' '))}</h2></div>
      <button class="icon-btn gl-close" data-gl-close aria-label="Schließen">${ICONS.close}</button></header>
      <div class="gl-body"><p id="gl-def">Zu diesem Begriff gibt es noch keinen Glossareintrag.</p></div>`;
  } else {
    const ctx = contextSubject();
    const subject = ctx && g.subjects.includes(ctx) ? ctx : g.subjects[0];
    const chapters = g.chapters.filter((c) => chapterSubject(c) === subject);
    const meta = await loadSubject(subject).catch(() => null);
    if (token !== openToken) return;
    const titleOf = new Map(meta?.manifest.chapters.map((c) => [c.id, c.title.de]) ?? []);
    const ex = g.molecule ? molecules?.get(g.molecule) : undefined;
    sheet.innerHTML = render(g, subject, chapters, titleOf, glossary!, ex?.kind === 'molecule' ? ex : undefined);
  }
  const wasHidden = host.hidden;
  host.hidden = false;
  document.documentElement.classList.add('gl-open');
  setBackgroundInert(true);
  place();
  if (wasHidden) requestAnimationFrame(() => host!.classList.add('is-open'));
  sheet.scrollTop = 0;
  sheet.focus({ preventScroll: true });
  // Skizze nachladen; im Beispiel die Gruppe hervorheben, um die es im Begriff geht
  if (sheet.querySelector('[data-mol]')) {
    await hydrateMolecules(sheet);
    if (token !== openToken) return;
    if (g) sheet.querySelectorAll(`.gl-mol .fg[data-term="${CSS.escape(g.id)}"]`).forEach((el) => el.classList.add('is-focus'));
    place();
  }
}

function render(
  g: GlossaryEntry,
  subject: Subject,
  chapters: string[],
  titleOf: Map<string, string>,
  all: Map<string, GlossaryEntry>,
  example?: MoleculeInfo,
): string {
  const other: Lang = lang === 'de' ? 'en' : 'de';
  const related = (g.related ?? []).map((r) => all.get(r)).filter((r): r is GlossaryEntry => !!r);
  const subjLabel = g.subjects.map((s) => SUBJECTS[s].de).join(' · ');
  const href = `#/s/${subject}/chapters/${chapters.join(',')}`;
  return `<div class="gl-handle" aria-hidden="true"></div>
    <header class="gl-head">
      ${stack.length > 1 ? `<button class="icon-btn gl-back" data-gl-back aria-label="Zurück zum vorigen Begriff">${ICONS.back}</button>` : ''}
      <div class="gl-titles">
        <span class="label">Glossar · ${esc(subjLabel)}</span>
        <h2 id="gl-title" lang="en">${renderMarkup(g.en, { terms: false })}</h2>
        <p class="gl-de" lang="de">${renderMarkup(g.de, { terms: false })}</p>
        ${g.etym ? `<div class="gl-etym" aria-label="${lang === 'de' ? 'Wortherkunft' : 'Word origin'}">${renderEtymology(g.etym, lang)}</div>` : ''}
      </div>
      <button class="icon-btn gl-close" data-gl-close aria-label="Schließen" data-testid="glossary-close">${ICONS.close}</button>
    </header>
    <div class="gl-body">
      <p id="gl-def" lang="${lang}" data-testid="glossary-def">${renderMarkup(g.def[lang])}</p>
      ${g.formula ? `<div class="gl-formula" aria-label="Formel">${renderMarkup(g.formula, { terms: false })}</div>` : ''}
      ${
        example
          ? `<figure class="gl-sketch" data-testid="glossary-sketch">
              <div class="gl-mol" data-mol="${esc(g.molecule!)}"></div>
              <figcaption class="small muted">Beispiel: <span lang="en">${esc(example.name.en)}</span></figcaption>
            </figure>`
          : ''
      }
      ${
        related.length
          ? `<div class="gl-related"><span class="small muted">Siehe auch</span>
              <div class="chips">${related.map((r) => `<button type="button" class="chip" data-term="${esc(r.id)}" lang="en">${renderMarkup(r.en, { terms: false })}</button>`).join('')}</div></div>`
          : ''
      }
      <div class="gl-actions">
        ${
          chapters.length
            ? `<a class="btn btn-primary btn-block" href="${esc(href)}" data-testid="glossary-more">Mehr Fragen zu diesem Thema</a>
               <p class="small muted gl-chapters">${chapters.map((c) => `${esc(c)} · ${esc(titleOf.get(c) ?? '')}`).join('<br>')}</p>`
            : ''
        }
        <button type="button" class="btn btn-ghost btn-small" data-gl-lang data-testid="glossary-lang">Erklärung auf ${other === 'en' ? 'Englisch' : 'Deutsch'}</button>
      </div>
    </div>`;
}

/** Desktop: als Popover neben dem Begriff; Handy: Bottom Sheet (per CSS). */
function place(): void {
  if (!sheet) return;
  sheet.style.removeProperty('top');
  sheet.style.removeProperty('left');
  sheet.style.removeProperty('max-height');
  const desktop = matchMedia(DESKTOP).matches;
  host!.classList.toggle('is-popover', desktop);
  if (!desktop || !opener || !opener.isConnected) return;
  const r = opener.getBoundingClientRect();
  const w = Math.min(400, innerWidth - 32);
  const below = innerHeight - r.bottom;
  const above = r.top;
  const maxH = Math.max(220, Math.min(560, (below > above ? below : above) - 24));
  sheet.style.maxHeight = `${maxH}px`;
  const left = Math.min(Math.max(16, r.left + r.width / 2 - w / 2), innerWidth - w - 16);
  sheet.style.left = `${left}px`;
  const h = Math.min(sheet.scrollHeight, maxH);
  sheet.style.top = `${below > above ? r.bottom + 10 : Math.max(16, r.top - 10 - h)}px`;
}

/** Molekül-Seite: Name, Stoffklasse, Summenformel und die antippbaren Teile. */
function renderMolecule(id: string, m: MoleculeInfo, chapterTitle: string): string {
  const other: Lang = lang === 'de' ? 'en' : 'de';
  const terms = new Map<string, { label: string; count: number }>();
  for (const gr of m.groups) {
    const t = terms.get(gr.term);
    if (t) t.count += gr.count;
    else terms.set(gr.term, { label: gr[lang], count: gr.count });
  }
  const de = lang === 'de';
  return `<div class="gl-handle" aria-hidden="true"></div>
    <header class="gl-head">
      ${stack.length > 1 ? `<button class="icon-btn gl-back" data-gl-back aria-label="Zurück">${ICONS.back}</button>` : ''}
      <div class="gl-titles">
        <span class="label">Molekül · Chemie</span>
        <h2 id="gl-title" lang="en" data-testid="molecule-name">${esc(m.name.en)}</h2>
        <p class="gl-de" lang="de">${esc(m.name.de)}</p>
      </div>
      <button class="icon-btn gl-close" data-gl-close aria-label="Schließen" data-testid="glossary-close">${ICONS.close}</button>
    </header>
    <div class="gl-body">
      <figure class="gl-sketch"><div class="gl-mol" data-mol="${esc(id)}"></div></figure>
      <dl class="mol-facts" id="gl-def" data-testid="molecule-facts">
        <div><dt>${de ? 'Stoffklasse' : 'Class'}</dt><dd lang="${lang}">${esc(m.class[lang])}</dd></div>
        <div><dt>${de ? 'Summenformel' : 'Molecular formula'}</dt><dd data-testid="molecule-formula">${renderMarkup(`$${m.formula}$`, { terms: false })}</dd></div>
        ${m.stereocentres ? `<div><dt>${de ? 'Chirale C-Atome' : 'Chiral carbons'}</dt><dd>${m.stereocentres}</dd></div>` : ''}
      </dl>
      ${
        terms.size
          ? `<div class="gl-related"><span class="small muted">${de ? 'Antippbare Teile' : 'Tappable parts'}</span>
              <div class="chips">${[...terms]
                .map(([term, t]) => `<button type="button" class="chip" data-term="${esc(term)}" lang="${lang}">${esc(t.label)}${t.count > 1 ? ` <span class="muted">×${t.count}</span>` : ''}</button>`)
                .join('')}</div></div>`
          : ''
      }
      <div class="gl-actions">
        <a class="btn btn-primary btn-block" href="#/s/chemistry/chapters/${esc(m.chapter)}" data-testid="glossary-more">Mehr Fragen zu diesem Thema</a>
        <p class="small muted gl-chapters">${esc(m.chapter)} · ${esc(chapterTitle)}</p>
        <button type="button" class="btn btn-ghost btn-small" data-gl-lang data-testid="glossary-lang">Texte auf ${other === 'en' ? 'Englisch' : 'Deutsch'}</button>
      </div>
    </div>`;
}

function close(restoreFocus: boolean): void {
  if (!host || host.hidden) return;
  openToken++;
  host.classList.remove('is-open');
  setBackgroundInert(false);
  document.documentElement.classList.remove('gl-open');
  const back = opener;
  opener = null;
  stack = [];
  const done = () => {
    if (!host!.classList.contains('is-open')) host!.hidden = true;
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) done();
  else window.setTimeout(done, 200);
  back?.classList.remove('is-active');
  if (restoreFocus && back?.isConnected && (back instanceof HTMLElement || back instanceof SVGElement)) back.focus({ preventScroll: true });
}

function setBackgroundInert(on: boolean): void {
  const app = document.getElementById('app');
  if (app) app.inert = on;
}

function trapFocus(e: KeyboardEvent): void {
  const items = [...sheet!.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]')].filter((el) => el.offsetParent !== null);
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  const active = document.activeElement;
  if (e.shiftKey && (active === first || active === sheet)) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && active === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Nach unten wischen schließt das Bottom Sheet. */
function initSwipe(): void {
  let startY = 0;
  let dy = 0;
  let dragging = false;
  sheet!.addEventListener(
    'touchstart',
    (e) => {
      if (host!.classList.contains('is-popover') || sheet!.scrollTop > 0) return;
      dragging = true;
      startY = e.touches[0].clientY;
      dy = 0;
    },
    { passive: true },
  );
  sheet!.addEventListener(
    'touchmove',
    (e) => {
      if (!dragging) return;
      dy = Math.max(0, e.touches[0].clientY - startY);
      if (dy > 0) sheet!.style.transform = `translateY(${dy}px)`;
    },
    { passive: true },
  );
  sheet!.addEventListener('touchend', () => {
    if (!dragging) return;
    dragging = false;
    sheet!.style.removeProperty('transform');
    if (dy > 90) close(true);
  });
}
