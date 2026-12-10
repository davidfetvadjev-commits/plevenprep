import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/inter/700.css';
import '@fontsource/inter/800.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';

import { html, mount } from './core/dom';
import { markActiveNav, renderShell } from './ui/shell';
import { renderHome } from './views/home';
import { renderSubject } from './views/subject';
import { renderQuiz } from './views/quiz';
import { renderResult } from './views/result';
import { isSubject } from './core/data';

const main = renderShell(document.getElementById('app')!);
let cleanup: (() => void) | void;

async function route(): Promise<void> {
  const hash = location.hash || '#/';
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (cleanup) cleanup();
  cleanup = undefined;
  markActiveNav(hash);
  try {
    if (parts.length === 0) cleanup = renderHome(main);
    else if (parts[0] === 's' && isSubject(parts[1])) cleanup = await renderSubject(main, parts[1]);
    else if (parts[0] === 'quiz') cleanup = await renderQuiz(main);
    else if (parts[0] === 'result') cleanup = await renderResult(main);
    else location.hash = '#/';
  } catch (err) {
    console.error(err);
    mount(main, html`<div class="card"><h2>Hoppla</h2><p>${String((err as Error).message)}</p><a class="btn btn-primary" href="#/">Zur Startseite</a></div>`);
  }
  if (!parts.includes('quiz')) window.scrollTo(0, 0);
}

window.addEventListener('hashchange', route);
route();
