/** Minimaler, sicherer HTML-Template-Helfer: Interpolationen werden escaped, außer sie sind `raw()`. */

const RAW = Symbol('raw');
export interface Raw {
  [RAW]: true;
  html: string;
}

export function raw(html: string): Raw {
  return { [RAW]: true, html };
}

export function esc(s: unknown): string {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isRaw(v: unknown): v is Raw {
  return typeof v === 'object' && v !== null && RAW in v;
}

function toHtml(v: unknown): string {
  if (v === null || v === undefined || v === false) return '';
  if (Array.isArray(v)) return v.map(toHtml).join('');
  if (isRaw(v)) return v.html;
  return esc(v);
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): Raw {
  let out = '';
  strings.forEach((s, i) => {
    out += s;
    if (i < values.length) out += toHtml(values[i]);
  });
  return raw(out);
}

export function mount(el: HTMLElement, content: Raw): void {
  el.innerHTML = content.html;
}

export const $ = <T extends Element = HTMLElement>(sel: string, root: ParentNode = document): T | null =>
  root.querySelector<T>(sel);

/** Klick-Delegation über data-action-Attribute. */
export function onAction(
  root: HTMLElement,
  handlers: Record<string, (el: HTMLElement, ev: Event) => void>,
): () => void {
  const listener = (ev: Event) => {
    const target = ev.target as HTMLElement | null;
    const el = target?.closest<HTMLElement>('[data-action]');
    if (!el || !root.contains(el)) return;
    const fn = handlers[el.dataset.action!];
    if (fn) fn(el, ev);
  };
  root.addEventListener('click', listener);
  return () => root.removeEventListener('click', listener);
}

export const ICONS = {
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  close:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  chevron:
    '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>',
  back: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>',
  bio: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9.26 4.60H22.74M13.32 7.45H18.68M10.65 13.15H21.35M8.60 16.00H23.40M10.65 18.85H21.35M13.32 24.55H18.68M9.26 27.40H22.74" stroke-width="2"/><path d="M25.00 3.00 L24.92 3.54 L24.69 4.08 L24.31 4.62 L23.79 5.17 L23.14 5.71 L22.36 6.25 L21.48 6.79 L20.50 7.33 L19.44 7.88 L18.33 8.42 L17.17 8.96 L16.00 9.50 L14.83 10.04 L13.67 10.58 L12.56 11.12 L11.50 11.67 L10.52 12.21 L9.64 12.75 L8.86 13.29 L8.21 13.83 L7.69 14.38 L7.31 14.92 L7.08 15.46 L7.00 16.00 L7.08 16.54 L7.31 17.08 L7.69 17.62 L8.21 18.17 L8.86 18.71 L9.64 19.25 L10.52 19.79 L11.50 20.33 L12.56 20.88 L13.67 21.42 L14.83 21.96 L16.00 22.50 L17.17 23.04 L18.33 23.58 L19.44 24.12 L20.50 24.67 L21.48 25.21 L22.36 25.75 L23.14 26.29 L23.79 26.83 L24.31 27.38 L24.69 27.92 L24.92 28.46 L25.00 29.00" stroke-width="2.6"/><path d="M7.00 3.00 L7.08 3.54 L7.31 4.08 L7.69 4.62 L8.21 5.17 L8.86 5.71 L9.64 6.25 L10.52 6.79 L11.50 7.33 L12.56 7.88 L13.67 8.42 L14.83 8.96 L16.00 9.50 L17.17 10.04 L18.33 10.58 L19.44 11.12 L20.50 11.67 L21.48 12.21 L22.36 12.75 L23.14 13.29 L23.79 13.83 L24.31 14.38 L24.69 14.92 L24.92 15.46 L25.00 16.00 L24.92 16.54 L24.69 17.08 L24.31 17.62 L23.79 18.17 L23.14 18.71 L22.36 19.25 L21.48 19.79 L20.50 20.33 L19.44 20.88 L18.33 21.42 L17.17 21.96 L16.00 22.50 L14.83 23.04 L13.67 23.58 L12.56 24.12 L11.50 24.67 L10.52 25.21 L9.64 25.75 L8.86 26.29 L8.21 26.83 L7.69 27.38 L7.31 27.92 L7.08 28.46 L7.00 29.00" stroke-width="2.6"/></svg>',
  chem: '<svg viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" aria-hidden="true"><path d="M16 4 26.4 10v12L16 28 5.6 22V10Z"/><circle cx="16" cy="16" r="5.2" stroke-width="2"/></svg>',
  exam: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.3"/><circle cx="4.5" cy="12" r="1.3"/><circle cx="4.5" cy="18" r="1.3"/></svg>',
  pen: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/></svg>',
  molecule:
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 7.5 15 10.4v5.8L10 19.1l-5-2.9v-5.8z"/><path d="M15 10.4 19.5 8M10 7.5V3"/><circle cx="20.5" cy="7.4" r="1.4"/></svg>',
  book: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/></svg>',
  box: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7"/></svg>',
  home: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 11 12 4l9 7"/><path d="M5 10v10h14V10"/></svg>',
  cog: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/></svg>',
};

