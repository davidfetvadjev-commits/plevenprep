import { esc } from './dom';
import type { EtymLang, Etymology, Lang } from './types';

/** Sprachbezeichnungen wie bei Wikipedia (DE abgekürzt) */
const LANG_LABEL: Record<EtymLang, Record<Lang, string>> = {
  la: { de: 'lat.', en: 'Latin' },
  grc: { de: 'griech.', en: 'Greek' },
  ar: { de: 'arab.', en: 'Arabic' },
  fr: { de: 'franz.', en: 'French' },
  non: { de: 'altnord.', en: 'Old Norse' },
  sa: { de: 'Sanskrit', en: 'Sanskrit' },
};

const quote = (s: string, lang: Lang) => (lang === 'de' ? `‚${s}‘` : `‘${s}’`);

/**
 * Wortherkunft als HTML, z. B. „(griech. ὅμοιος hómoios ‚gleich‘ + στάσις stásis ‚Stillstand‘)“.
 * Die Sprache wird nur genannt, wenn sie wechselt oder ein „von …“ folgt.
 */
export function renderEtymology(e: Etymology, lang: Lang): string {
  let prev: EtymLang | null = null;
  const parts = e.parts.map((p) => {
    const join = prev === null ? '' : p.from ? (lang === 'de' ? ', von ' : ', from ') : ' + ';
    const label = p.from || p.lang !== prev ? `<span class="ety-lang">${LANG_LABEL[p.lang][lang]}</span> ` : '';
    prev = p.lang;
    const word =
      p.lang === 'ar'
        ? `<bdi class="ety-w" lang="ar" dir="rtl">${esc(p.word)}</bdi>`
        : `<span class="ety-w${p.tr ? '' : ' is-latin'}" lang="${p.lang}">${esc(p.word)}</span>`;
    const tr = p.tr ? ` <span class="ety-tr">${esc(p.tr)}</span>` : '';
    return `${join}${label}${word}${tr} <span class="ety-mean">${esc(quote(p[lang], lang))}</span>`;
  });
  const line = parts.length ? `<p class="gl-ety" data-testid="glossary-etym">(${parts.join('')})</p>` : '';
  const note = e.note ? `<p class="gl-ety-note"${parts.length ? '' : ' data-testid="glossary-etym"'}>${esc(e.note[lang])}</p>` : '';
  return line + note;
}

/** Suchtext: Ursprungswörter, Umschriften und Bedeutungen */
export function etymologySearchText(e: Etymology | undefined): string {
  return e ? e.parts.map((p) => `${p.word} ${p.tr ?? ''} ${p.de} ${p.en}`).join(' ') : '';
}
