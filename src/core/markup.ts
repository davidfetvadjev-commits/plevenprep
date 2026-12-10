import { esc } from './dom';
import { renderFormula } from './formula';

/**
 * Explizites Text-Markup (keine automatische Erkennung):
 *   [[term-id]]            Glossarbegriff, Anzeige = id mit Leerzeichen
 *   [[term-id|Anzeige]]    Glossarbegriff mit eigenem Anzeigetext
 *   $H2SO4$                Formel (siehe formula.ts)
 *   {{mol:id}}             Molekül-SVG (wird nachgeladen)
 *   **fett**               Hervorhebung
 * Innerhalb von [[…|Anzeige]] darf eine Formel stehen: [[sulfuric-acid|$H2SO4$]].
 */
const TOKEN = /\[\[([a-z0-9-]+)(?:\|((?:[^\]]|\](?!\]))+))?\]\]|\$([^$]+)\$|\{\{mol:([a-z0-9-]+)\}\}|\*\*([^*]+)\*\*/g;

export interface RenderOpts {
  /** Glossarbegriffe als antippbare Buttons rendern (Standard: true) */
  terms?: boolean;
}

export function renderMarkup(text: string, opts: RenderOpts = {}): string {
  const terms = opts.terms !== false;
  let out = '';
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    out += esc(text.slice(last, m.index));
    last = m.index! + m[0].length;
    if (m[1]) {
      const id = m[1];
      const label = m[2] !== undefined ? renderMarkup(m[2], { terms: false }) : esc(id.replace(/-/g, ' '));
      out += terms
        ? // <span role=button> statt <button>: fließt wie Text (bricht um, klebt an Satzzeichen)
          `<span class="term" role="button" tabindex="0" data-term="${esc(id)}" aria-haspopup="dialog">${label}</span>`
        : label;
    } else if (m[3] !== undefined) {
      out += renderFormula(m[3]);
    } else if (m[4]) {
      out += `<span class="mol-inline" data-mol="${esc(m[4])}" role="img" aria-label="Strukturformel"></span>`;
    } else if (m[5]) {
      out += `<strong>${esc(m[5])}</strong>`;
    }
  }
  out += esc(text.slice(last));
  return out;
}

/** Reiner Text ohne Markup (für aria-Labels, Suche, Vergleiche). */
export function plainText(text: string): string {
  return text
    .replace(/\[\[([a-z0-9-]+)(?:\|((?:[^\]]|\](?!\]))+))?\]\]/g, (_, id: string, label?: string) =>
      label !== undefined ? label : id.replace(/-/g, ' '),
    )
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\{\{mol:([a-z0-9-]+)\}\}/g, '[$1]')
    .replace(/\*\*([^*]+)\*\*/g, '$1');
}

/** Alle referenzierten Glossar-IDs eines Textes. */
export function termIds(text: string): string[] {
  return [...text.matchAll(/\[\[([a-z0-9-]+)(?:\|[^\]]*)?\]\]/g)].map((m) => m[1]);
}

/** Alle referenzierten Molekül-IDs eines Textes. */
export function moleculeIds(text: string): string[] {
  return [...text.matchAll(/\{\{mol:([a-z0-9-]+)\}\}/g)].map((m) => m[1]);
}
