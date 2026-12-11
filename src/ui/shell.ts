import { html, ICONS, mount, raw } from '../core/dom';

const NAV: { href: string; label: string; icon: keyof typeof ICONS }[] = [
  { href: '#/', label: 'Start', icon: 'home' },
  { href: '#/s/biology', label: 'Biologie', icon: 'bio' },
  { href: '#/s/chemistry', label: 'Chemie', icon: 'chem' },
  { href: '#/glossary', label: 'Glossar', icon: 'book' },
  { href: '#/molecules', label: 'Strukturformeln', icon: 'molecule' },
  { href: '#/settings', label: 'Einstellungen', icon: 'cog' },
];

export function renderShell(root: HTMLElement): HTMLElement {
  mount(
    root,
    html`<div class="app-shell">
      <header class="site-header">
        <a class="brand" href="#/" aria-label="Dictis Medicus – zur Startseite">
          <img class="brand-logo" src="./icons/logo-96.png" srcset="./icons/logo-96.png 1x, ./icons/logo-192.png 2x" width="40" height="40" alt="" />
          <span>Dictis Medicus<small>Med-Aufnahme-Training</small></span>
        </a>
        <button class="icon-btn" id="menu-btn" aria-label="Menü öffnen" aria-expanded="false" aria-controls="drawer">
          ${raw(ICONS.menu)}
        </button>
      </header>
      <main id="main" tabindex="-1"></main>
      <footer class="site-footer">
        <p>Dictis Medicus ist eine inoffizielle, private Lernseite – keine Verbindung zu einer Universität.</p>
        <p>Originalfragen stammen aus öffentlich zugänglichen Mustertests.</p>
      </footer>
      <div class="drawer-backdrop" data-close-drawer></div>
      <nav class="drawer" id="drawer" aria-label="Hauptmenü" aria-hidden="true">
        <div class="drawer-head">
          <span>Menü</span>
          <button class="icon-btn" data-close-drawer aria-label="Menü schließen">${raw(ICONS.close)}</button>
        </div>
        ${NAV.map((n) => html`<a href="${n.href}" data-nav>${raw(ICONS[n.icon])}<span>${n.label}</span></a>`)}
      </nav>
    </div>`,
  );

  const shell = root.firstElementChild as HTMLElement;
  const btn = root.querySelector<HTMLButtonElement>('#menu-btn')!;
  const drawer = root.querySelector<HTMLElement>('#drawer')!;

  const setOpen = (open: boolean) => {
    shell.classList.toggle('drawer-open', open);
    btn.setAttribute('aria-expanded', String(open));
    drawer.setAttribute('aria-hidden', String(!open));
    if (open) drawer.querySelector<HTMLElement>('a')?.focus();
    else btn.focus({ preventScroll: true });
  };
  btn.addEventListener('click', () => setOpen(true));
  root.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-close-drawer]')) setOpen(false);
    if (t.closest('[data-nav]')) setOpen(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && shell.classList.contains('drawer-open')) setOpen(false);
  });

  return root.querySelector<HTMLElement>('#main')!;
}

export function markActiveNav(hash: string): void {
  document.querySelectorAll<HTMLAnchorElement>('.drawer a[data-nav]').forEach((a) => {
    const active = a.getAttribute('href') === (hash || '#/');
    if (active) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
}
