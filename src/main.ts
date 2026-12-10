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
import { renderSetup, type SetupMode } from './views/setup';
import { renderSettings } from './views/settings';
import { renderGlossary } from './views/glossary';
import { renderMolecules } from './views/molecules';
import { initGlossarySheet } from './ui/glossary-sheet';
import { isSubject } from './core/data';

const main = renderShell(document.getElementById('app')!);
initGlossarySheet();
let cleanup: (() => void) | void;

async function route(): Promise<void> {
  const hash = location.hash || '#/';
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (cleanup) cleanup();
  cleanup = undefined;
  markActiveNav(hash);
  try {
    const setupModes: SetupMode[] = ['exam', 'mc', 'short', 'chapters'];
    if (parts.length === 0) await renderHome(main);
    else if (parts[0] === 's' && isSubject(parts[1]) && !parts[2]) cleanup = await renderSubject(main, parts[1]);
    else if (parts[0] === 's' && isSubject(parts[1]) && setupModes.includes(parts[2] as SetupMode))
      cleanup = await renderSetup(main, parts[1], parts[2] as SetupMode, parts[3]);
    else if (parts[0] === 'settings') cleanup = renderSettings(main);
    else if (parts[0] === 'glossary') cleanup = await renderGlossary(main, parts[1]);
    else if (parts[0] === 'molecules') cleanup = await renderMolecules(main, parts[1]);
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
