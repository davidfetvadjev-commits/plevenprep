/**
 * End-to-End-Test im iPhone-Viewport (390×844) mit Playwright.
 *
 *   npm run build && npm run e2e            (Screenshots → docs/screenshots/)
 *
 * Nutzt ein vorhandenes Playwright (lokal oder global installiert); PLAYWRIGHT_MODULE kann einen Pfad vorgeben.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const ROOT = new URL('../..', import.meta.url).pathname;
const SHOTS = join(ROOT, 'docs/screenshots');
const PORT = 4179;
const BASE = `http://localhost:${PORT}/`;

function loadPlaywright() {
  const candidates = [process.env.PLAYWRIGHT_MODULE, join(ROOT, 'node_modules/'), '/opt/node22/lib/node_modules/'].filter(Boolean);
  for (const c of candidates) {
    try {
      return createRequire(c.endsWith('/') ? c : c + '/')('playwright');
    } catch {
      /* nächster Kandidat */
    }
  }
  throw new Error('Playwright nicht gefunden (PLAYWRIGHT_MODULE setzen)');
}
const { chromium } = loadPlaywright();

// ---------- Hilfen ----------
let failures = 0;
let passes = 0;
function check(cond, msg) {
  if (cond) {
    passes++;
    console.log(`  ✓ ${msg}`);
  } else {
    failures++;
    console.error(`  ✗ ${msg}`);
  }
}

function loadQuestions(subject) {
  const dir = join(ROOT, 'public/data', subject, 'chapters');
  const map = new Map();
  for (const f of readdirSync(dir)) for (const q of JSON.parse(readFileSync(join(dir, f), 'utf8'))) map.set(q.id, q);
  return map;
}
const plain = (t) =>
  t
    .replace(/\[\[[a-z0-9-]+\|((?:[^\]]|\](?!\]))+)\]\]/g, '$1')
    .replace(/\[\[([a-z0-9-]+)\]\]/g, (_, id) => id.replace(/-/g, ' '))
    .replace(/\$([^$]+)\$/g, '$1')
    .replace(/\*\*/g, '');

/** WCAG-Kontrast zweier Hex-Farben */
function contrast(a, b) {
  const lum = (hex) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [l1, l2] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

// ---------- Server ----------
const server = spawn(process.execPath, [join(ROOT, 'node_modules/vite/bin/vite.js'), 'preview', '--port', String(PORT), '--strictPort'], {
  cwd: ROOT,
  stdio: ['ignore', 'pipe', 'pipe'],
});
const stopServer = () => server.exitCode === null && server.kill('SIGTERM');
process.on('exit', stopServer);
await new Promise((res, rej) => {
  const t = setTimeout(() => rej(new Error('Preview-Server startet nicht')), 15000);
  server.stdout.on('data', (d) => d.toString().includes(String(PORT)) && (clearTimeout(t), res()));
  server.on('exit', (c) => rej(new Error('Preview-Server beendet: ' + c)));
});

mkdirSync(SHOTS, { recursive: true });
const browser = await chromium.launch();
const context = await browser.newContext({
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  isMobile: true,
  hasTouch: true,
  userAgent:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
});
const page = await context.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
const dialogs = [];
page.on('dialog', (d) => (dialogs.push(d.message()), d.accept()));
const shot = (name, full = false) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: full });


/** Alle sichtbaren Bedienelemente ≥ 44 × 44 px (Glossarbegriffe im Fließtext ausgenommen). */
async function checkTapTargets(where) {
  const small = await page.$$eval('button, a, .option, input, textarea, .chip, .chapter-row', (els) =>
    els
      .filter((e) => {
        if (e.offsetParent === null || e.classList.contains('term') || e.closest('.site-footer')) return false;
        if (e.matches('input[type="checkbox"], input[type="file"]')) return false; // Tap-Ziel ist die ganze Zeile/der Button
        const r = e.getBoundingClientRect();
        return r.right > 0 && r.left < innerWidth; // ausgeblendete Elemente (Skip-Link) nicht mitzählen
      })
      .map((e) => {
        const r = e.getBoundingClientRect();
        return { tag: e.tagName, cls: e.className, h: Math.round(r.height), w: Math.round(r.width), txt: (e.textContent || '').trim().slice(0, 20) };
      })
      .filter((r) => r.h < 44 || r.w < 44),
  );
  check(small.length === 0, `${where}: alle Tap-Ziele ≥ 44 px${small.length ? ': ' + JSON.stringify(small) : ''}`);
  const wide = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check(wide <= 0, `${where}: nichts ragt seitlich über den Bildschirm${wide > 0 ? ` (+${wide} px)` : ''}`);
}

const sessionNow = () =>
  page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('helixa:v1:session') || 'null');
    return s && { qid: s.items[s.index]?.qid, index: s.index, items: s.items, deadline: s.deadline, feedback: s.feedback };
  });
const progressNow = () => page.evaluate(() => JSON.parse(localStorage.getItem('helixa:v1:progress') || 'null'));

/**
 * Spielt den laufenden Durchgang bis zur Ergebnisseite durch.
 * wrong: IDs, die absichtlich falsch beantwortet werden. onQuestion: Hook vor jeder Antwort.
 */
async function playThrough(map, { wrong = new Set(), onQuestion } = {}) {
  for (let guard = 0; guard < 120; guard++) {
    await page.waitForSelector('[data-testid="counter"], [data-testid="score"]');
    if (await page.$('[data-testid="score"]')) return;
    if (await page.$('[data-testid="continue-b"]')) {
      await page.tap('[data-testid="continue-b"]');
      continue;
    }
    const { qid } = await sessionNow();
    const q = map.get(qid);
    const bad = wrong.has(qid);
    if (onQuestion) await onQuestion(q);
    if (q.part === 'A') {
      const pick = bad ? q.options.find((o) => o.id !== q.answer).id : q.answer;
      await page.tap(`[data-testid="opt-${pick}"] .letter`);
    } else {
      for (const f of await page.$$('[data-field]')) await f.fill(bad ? 'no idea' : plain(q.short.sample));
      if (await page.$('[data-testid="check"]')) {
        await page.tap('[data-testid="check"]');
        await page.waitForSelector('.feedback, .self-rate');
        if (q.short.mode === 'self') await page.tap(`[data-testid="rate-${bad ? 'falsch' : 'richtig'}"]`);
      }
    }
    if (await page.$('[data-testid="finish"]')) {
      await page.tap('[data-testid="finish"]');
      await page.waitForSelector('[data-testid="score"]');
      return;
    }
    await page.tap('[data-testid="next"]');
  }
  throw new Error('playThrough: kein Ende erreicht');
}

try {
  // ---------- Start & Menü ----------
  console.log('Start & Menü');
  await page.goto(BASE);
  await page.waitForSelector('[data-testid="subject-biology"]');
  check((await page.textContent('.site-footer')).includes('inoffizielle'), 'Footer weist auf inoffizielle Seite hin');
  check(!(await page.content()).toLowerCase().includes('pleven'), 'kein Uni-Name im Branding der Seite');
  await shot('01-start');
  await page.click('#menu-btn');
  await page.waitForTimeout(250);
  check((await page.getAttribute('#drawer', 'aria-hidden')) === 'false', 'Burger-Menü öffnet');
  await shot('02-menu');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  check((await page.getAttribute('#drawer', 'aria-hidden')) === 'true', 'Esc schließt das Menü');

  // Hinweis „So funktioniert’s“ schließen und in den Einstellungen wieder einblenden
  {
    const box = await page.$eval('[data-testid="intro-close"]', (el) => { const r = el.getBoundingClientRect(); const c = el.closest('.card').getBoundingClientRect(); return { w: r.width, h: r.height, right: c.right - r.right, top: r.top - c.top }; });
    check(box.w >= 44 && box.h >= 44 && box.right < 12 && box.top < 12, `Kreuz oben rechts im Hinweis (${Math.round(box.w)}×${Math.round(box.h)} px)`);
    await page.$eval('[data-testid="intro"]', (el) => el.scrollIntoView({ block: 'center' }));
    await shot('01b-hinweis-mit-kreuz');
    await page.tap('[data-testid="intro-close"]');
    check((await page.$('[data-testid="intro"]')) === null, 'Kreuz schließt den Hinweis');
    await page.reload();
    await page.waitForSelector('[data-testid="subject-biology"]');
    check((await page.$('[data-testid="intro"]')) === null, 'Hinweis bleibt nach dem Neuladen geschlossen');
    await page.goto(BASE + '#/settings');
    await page.tap('[data-testid="chip-intro-show"]');
    await page.goto(BASE);
    await page.waitForSelector('[data-testid="intro"]');
    check(true, 'Einstellungen → Anzeige blendet den Hinweis wieder ein');
  }

  // ---------- Biologie Mustertest 1 komplett ----------
  console.log('Biologie Mustertest 1');
  const bio = loadQuestions('biology');
  const chem = loadQuestions('chemistry');
  const test1 = JSON.parse(readFileSync(join(ROOT, 'public/data/biology/tests/test-1.json'), 'utf8'));
  await page.click('[data-testid="subject-biology"]');
  await page.waitForSelector('[data-testid="start-test-1"]');
  await shot('03-biologie');
  await page.click('[data-testid="start-test-1"]');
  await page.waitForSelector('[data-testid="counter"]');
  check((await page.textContent('[data-testid="counter"]')).trim() === 'A 1/40', 'Zähler zeigt „A 1/40“');
  await shot('04-frage-a1');

  let termChecks = 0;
  for (let i = 0; i < 40; i++) {
    const q = bio.get(test1.parts.A[i]);
    // Tap-Trennung: Begriff in einer Option antippen darf nichts auswählen
    const termInOption = await page.$('.option .term');
    if (termInOption && termChecks < 3) {
      const termId = await termInOption.getAttribute('data-term');
      await termInOption.tap();
      await page.waitForSelector('.gl-host.is-open [data-testid="glossary-def"]');
      const checkedCount = await page.$$eval('.option[aria-checked="true"]', (els) => els.length);
      check(checkedCount === 0, `Frage A${i + 1}: Tipp auf Glossarbegriff wählt keine Antwort`);
      const title = (await page.textContent('#gl-title')).trim().toLowerCase();
      check(title.length > 0 && termId.replace(/-/g, ' ').startsWith(title.slice(0, 4)), `Frage A${i + 1}: Glossar-Fenster zeigt „${title}“ (${termId})`);
      if (termChecks === 0) await shot('24-glossar-aus-antwort');
      await page.tap('[data-testid="glossary-close"]');
      await page.waitForSelector('.gl-host', { state: 'hidden' });
      termChecks++;
    }
    // Frage 1 absichtlich falsch, Rest nach Lösungsschlüssel
    const pick = i === 0 ? q.options.find((o) => o.id !== q.answer).id : q.answer;
    await page.tap(`[data-testid="opt-${pick}"] .letter`);
    if (i === 0) {
      await page.waitForSelector('.feedback');
      check(await page.$eval('[data-testid="opt-' + pick + '"]', (el) => el.classList.contains('is-wrong')), 'falsche Antwort wird markiert');
      await shot('05-feedback-falsch', true);
    }
    if (i === 1) await shot('06-feedback-richtig', true);
    await page.tap('[data-testid="next"]');
  }
  check(termChecks > 0, `Tap-Trennung geprüft (${termChecks}×)`);

  await page.waitForSelector('[data-testid="continue-b"]');
  await shot('07-teilwechsel');
  check(true, 'Teilwechsel-Karte A → B erscheint');
  await page.tap('[data-testid="continue-b"]');
  await page.waitForSelector('[data-testid="counter"]');
  check((await page.textContent('[data-testid="counter"]')).trim() === 'B 1/5', 'Zähler zeigt „B 1/5“');

  for (let i = 0; i < 5; i++) {
    const q = bio.get(test1.parts.B[i]);
    const fields = await page.$$('[data-field]');
    const answer = i === 4 ? 'no idea' : plain(q.short.sample);
    for (const f of fields) await f.fill(answer);
    if (i === 0) await shot('08-kurzantwort');
    await page.tap('[data-testid="check"]');
    await page.waitForSelector('.feedback, .self-rate');
    if (q.short.mode === 'self') await page.tap('[data-testid="rate-richtig"]');
    if (i === 4) await shot('09-kurzantwort-falsch', true);
    if (i < 4) await page.tap('[data-testid="next"]');
  }
  await page.tap('[data-testid="finish"]');
  await page.waitForSelector('[data-testid="score"]');
  const score = (await page.textContent('[data-testid="score"]')).trim();
  check(score === '43 / 45', `Ergebnis 43 / 45 (1 MC + 1 Kurzantwort absichtlich falsch) – angezeigt: ${score}`);
  check((await page.textContent('[data-testid="score-A"]')).includes('39 / 40'), 'Teil A: 39 / 40');
  check((await page.textContent('[data-testid="score-B"]')).includes('4 / 5'), 'Teil B: 4 / 5');
  await shot('10-ergebnis');
  await shot('11-ergebnis-ganz', true);
  await checkTapTargets('Ergebnis Biologie');

  await page.tap('[data-testid="retry"]');
  await page.waitForSelector('[data-testid="counter"]');
  const retryCounter = (await page.textContent('[data-testid="counter"]')).trim();
  check(retryCounter === 'A 1/1', `„Falsche Fragen wiederholen“ startet mit den Fehlern (${retryCounter})`);

  // ---------- Chemie: Sonderfälle ----------
  console.log('Chemie Mustertest 1');
  await page.goto(BASE + '#/s/chemistry');
  await page.waitForSelector('[data-testid="start-test-1"]');
  await page.click('[data-testid="start-test-1"]');
  await page.waitForSelector('[data-testid="counter"]');
  // Tastatur: Tab bis zur ersten Option, Leertaste wählt
  await page.focus('#q-stem');
  for (let k = 0; k < 8; k++) {
    await page.keyboard.press('Tab');
    if (await page.evaluate(() => document.activeElement?.classList.contains('option'))) break;
  }
  await page.keyboard.press('Space');
  check((await page.$$('.option[aria-checked="true"]')).length === 1, 'Tastatur: Option per Tab + Leertaste wählbar');
  check((await page.textContent('[data-testid="opt-B"] .letter')).trim() === 'b', 'Chemie-Optionen mit Kleinbuchstaben a–d');
  await page.tap('[data-testid="next"]');
  await page.waitForSelector('.q-statements');
  check((await page.$$('.q-statements li')).length === 4, 'Kombinationsfrage zeigt Aussagen A–D');
  await shot('12-chemie-kombination', true);

  const jump = async (n) => {
    await page.evaluate((idx) => {
      const s = JSON.parse(localStorage.getItem('helixa:v1:session'));
      s.index = idx;
      localStorage.setItem('helixa:v1:session', JSON.stringify(s));
    }, n);
    await page.goto(BASE + '#/s/chemistry');
    await page.goto(BASE + '#/quiz');
    await page.waitForSelector('[data-testid="counter"]');
    if (await page.$('[data-testid="continue-b"]')) await page.tap('[data-testid="continue-b"]');
    await page.waitForTimeout(300);
  };
  await jump(26);
  check((await page.$$('.option .opt-text svg')).length === 4, 'A27: alle vier Antwortoptionen als SVG-Strukturformel');
  check((await page.$$('.q-figure svg')).length === 1, 'A27: Reaktionsschema als SVG');
  await shot('13-chemie-a27-struktur', true);
  await checkTapTargets('Chemie A27');

  // ---------- Phase d: antippbare Strukturformeln ----------
  console.log('Strukturformeln');
  const chosen = () => page.$$eval('.option[aria-checked="true"]', (x) => x.map((o) => o.dataset.opt));
  const sheetOpen = () => page.$eval('.gl-host', (h) => !h.hidden);
  const closeSheet = async () => {
    await page.tap('[data-testid="glossary-close"]');
    await page.waitForSelector('.gl-host', { state: 'hidden' });
  };
  /** Punkt auf dem Molekül, aber außerhalb jeder antippbaren Gruppe */
  const bodyPoint = (sel) =>
    page.$eval(sel, (s) => {
      s.scrollIntoView({ block: 'center' });
      const r = s.getBoundingClientRect();
      for (let y = r.top + 4; y < r.bottom; y += 4)
        for (let x = r.left + 4; x < r.right; x += 4) {
          const el = document.elementFromPoint(x, y);
          if (el && s.contains(el) && !el.closest('.fg')) return { x, y };
        }
      return null;
    });
  check(await page.$eval('.q-card', (e) => e.hasAttribute('data-mol-locked')), 'A27: Molekül-Infos vor dem Antworten gesperrt (kein Lösungshinweis)');
  check((await page.$$('.q-card .fg')).length >= 8, `A27: funktionelle Gruppen sind antippbar (${(await page.$$('.q-card .fg')).length})`);
  const optFg = await page.$('[data-testid="opt-B"] .fg');
  const optFgTerm = await optFg.getAttribute('data-term');
  await optFg.tap();
  await page.waitForSelector('.gl-host.is-open #gl-title');
  check((await chosen()).length === 0, `A27: Tipp auf eine Gruppe in Antwort b wählt keine Antwort`);
  check((await page.textContent('#gl-title')).trim().length > 0 && optFgTerm === 'halogen-derivative', `A27: Gruppe öffnet das Glossar („${(await page.textContent('#gl-title')).trim()}“)`);
  check(!!(await page.$('[data-testid="glossary-sketch"] svg')), 'Glossar-Fenster zeigt ein Beispielmolekül mit markierter Gruppe');
  await shot('29-molekuel-gruppe-glossar');
  await closeSheet();
  const pD = await bodyPoint('[data-testid="opt-D"] svg');
  await page.touchscreen.tap(pD.x, pD.y);
  await page.waitForSelector('.feedback');
  check(JSON.stringify(await chosen()) === '["D"]' && !(await sheetOpen()), 'A27: Tipp auf das Molekül selbst wählt die Antwort (d), kein Fenster');
  check(await page.$eval('[data-testid="opt-D"]', (el) => el.classList.contains('is-correct')), 'A27: Markownikow-Produkt (d) richtig');
  check(!(await page.$eval('.q-card', (e) => e.hasAttribute('data-mol-locked'))), 'A27: nach dem Antworten sind die Moleküle frei');
  const pC = await bodyPoint('[data-testid="opt-C"] svg');
  await page.touchscreen.tap(pC.x, pC.y);
  await page.waitForSelector('[data-testid="molecule-formula"]');
  const molName = (await page.textContent('[data-testid="molecule-name"]')).trim();
  const molFormula = (await page.textContent('[data-testid="molecule-formula"]')).replace(/\s/g, '');
  check(molFormula === 'C9H11Cl', `Molekül-Fenster: ${molName}, Summenformel ${molFormula}`);
  check((await page.$$('.gl-sheet .mol-facts dt')).length >= 2, 'Molekül-Fenster zeigt Stoffklasse und Summenformel');
  await shot('30-molekuel-fenster');
  await closeSheet();
  await jump(38);
  check((await page.$$('.q-figure svg')).length === 1, 'A39: Haworth-Projektion als SVG');
  await shot('14-chemie-a39-haworth', true);
  // Tastatur: Gruppe per Tab-Fokus + Enter öffnen, Esc gibt den Fokus zurück
  await page.focus('.q-figure .fg[data-fg="anomeric-hydroxyl"]');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.gl-host.is-open #gl-title');
  const anomerTitle = (await page.textContent('#gl-title')).trim();
  check(/anomer/i.test(anomerTitle) && (await chosen()).length === 0, `A39: anomeres OH per Enter öffnet „${anomerTitle}“, keine Antwort gewählt`);
  const focused = await page.waitForSelector('.gl-sheet .fg.is-focus', { timeout: 5000 }).then((el) => el.getAttribute('data-term')).catch(() => null);
  check(focused === 'anomer', `Beispielmolekül hebt die passende Gruppe hervor (${focused})`);
  await shot('31-haworth-anomer');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.gl-host', { state: 'hidden' });
  check(await page.evaluate(() => document.activeElement?.closest('.fg')?.dataset.fg === 'anomeric-hydroxyl'), 'Esc schließt, Fokus kehrt zur Gruppe zurück');
  await checkTapTargets('Chemie A39');
  await jump(40);
  check((await page.$$('[data-field]')).length === 2, 'B1: zwei Antwortfelder (Reduktions-/Oxidationsmittel)');
  const f = await page.$$('[data-field]');
  await f[0].fill('CH₄');
  await f[1].fill('cl2');
  await page.tap('[data-testid="check"]');
  await page.waitForSelector('.feedback');
  check((await page.textContent('.feedback')).toLowerCase().includes('richtig'), 'B1: „CH₄“ und „cl2“ werden als richtig erkannt');
  await shot('15-chemie-b1', true);
  await checkTapTargets('Chemie B1');
  await jump(41);
  await page.tap('[data-testid="check"]');
  await page.waitForSelector('[data-testid="rate-teilweise"]');
  check(true, 'B2: Musterlösung + Selbstbewertung richtig/teilweise/falsch');
  await shot('16-chemie-b2-selbstbewertung', true);


  // ---------- Phase b: Fehlerkiste ----------
  console.log('Fehlerkiste');
  await page.goto(BASE + '#/');
  await page.waitForSelector('[data-testid="box-biology"]');
  check((await page.textContent('[data-testid="box-biology"]')).includes('2'), 'Startseite: Fehlerkiste Biologie zeigt 2 Fragen');
  let prog = await progressNow();
  check(
    JSON.stringify(Object.keys(prog.errorBox.biology).sort()) === JSON.stringify([test1.parts.A[0], test1.parts.B[4]].sort()),
    'Fehlerkiste enthält genau die zwei falsch beantworteten Fragen',
  );
  await page.goto(BASE + '#/s/biology');
  await page.waitForSelector('[data-testid="mode-errors"]');
  check((await page.textContent('[data-testid="mode-errors"]')).includes('(2)'), 'Fachseite: „Fehlerkiste (2)“');
  await page.tap('[data-testid="mode-errors"]');
  await playThrough(bio);
  prog = await progressNow();
  check(
    Object.values(prog.errorBox.biology).length === 2 && Object.values(prog.errorBox.biology).every((e) => e.streak === 1),
    '1× richtig: Fragen bleiben in der Kiste (Serie 1/2)',
  );
  check((await page.textContent('[data-testid="box-info"]')).length > 0, 'Ergebnisseite zeigt Fehlerkisten-Info');
  await page.goto(BASE + '#/s/biology');
  await page.tap('[data-testid="mode-errors"]');
  await playThrough(bio);
  prog = await progressNow();
  check(Object.keys(prog.errorBox.biology).length === 0, '2× richtig in Folge: Fehlerkiste ist leer');
  await page.goto(BASE + '#/s/biology');
  await page.waitForSelector('[data-testid="mode-errors"]');
  check(await page.$eval('[data-testid="mode-errors"]', (el) => el.disabled), 'leere Fehlerkiste ist nicht startbar');

  // ---------- Phase b: Quellfilter ----------
  console.log('Quellfilter');
  await page.tap('[data-testid="chip-source-generated"]');
  await page.waitForTimeout(150);
  check(
    !(await page.$('.notice-inline')) && !(await page.$eval('[data-testid="mode-exam"]', (el) => el.classList.contains('is-disabled'))),
    'Bio-Filter „Neu“: Modi verfügbar, kein Hinweis',
  );
  await page.tap('[data-testid="mode-exam"]');
  await page.waitForSelector('[data-testid="start"]');
  await page.tap('[data-testid="start"]');
  await page.waitForSelector('.q-card');
  {
    const s = await sessionNow();
    const ids = s.items.map((i) => i.qid ?? i.id);
    const gen = ids.filter((id) => /-g\d\d$/.test(String(id))).length;
    const pa = s.items.filter((i) => i.part === 'A').length;
    const pb = s.items.filter((i) => i.part === 'B').length;
    check(pa === 40 && pb === 5 && gen === ids.length, `Bio-Simulation nur neue Fragen: 40 + 5, alle neu (${pa} + ${pb}, neu ${gen}/${ids.length})`);
  }
  await shot('34-neue-frage', true);
  await page.evaluate(() => localStorage.removeItem('helixa:v1:session'));
  await page.goto(BASE + '#/s/chemistry');
  await page.waitForSelector('[data-testid="chip-source-generated"]');
  await page.tap('[data-testid="chip-source-generated"]');
  await page.waitForSelector('.notice-inline');
  check(await page.$eval('[data-testid="mode-exam"]', (el) => el.classList.contains('is-disabled')), 'Chemie-Filter „Neu“ (noch leer): Modi gesperrt + Hinweis');
  await page.tap('[data-testid="chip-source-both"]');
  await page.goto(BASE + '#/s/biology');
  await page.waitForSelector('[data-testid="chip-source-both"]');
  await page.tap('[data-testid="chip-source-both"]');
  await page.waitForTimeout(150);
  check(!(await page.$eval('[data-testid="mode-exam"]', (el) => el.classList.contains('is-disabled'))), 'Filter „Beide“: Modi wieder verfügbar');

  // ---------- Phase b: Prüfungssimulation ----------
  console.log('Prüfungssimulation');
  await page.tap('[data-testid="mode-exam"]');
  await page.waitForSelector('[data-testid="start"]');
  await shot('17-simulation-setup', true);
  await checkTapTargets('Simulation-Setup');
  await page.tap('[data-testid="chip-timer-60"]');
  await page.tap('[data-testid="start"]');
  await page.waitForSelector('[data-testid="timer"]');
  let sess = await sessionNow();
  const partCount = (p) => sess.items.filter((i) => i.part === p).length;
  check(partCount('A') === 40 && partCount('B') === 5, `Bio-Simulation: 40 MC + 5 Kurzantworten (${partCount('A')} + ${partCount('B')})`);
  check(new Set(sess.items.map((i) => i.qid)).size === 45, 'keine Frage doppelt');
  const groups = sess.items.map((i) => bio.get(i.qid).origin?.variantGroup ?? i.qid);
  check(new Set(groups).size === 45, 'keine wortgleichen Duplikate aus verschiedenen Mustertests');
  const order = JSON.parse(readFileSync(join(ROOT, 'public/data/biology/manifest.json'), 'utf8')).chapters.map((c) => c.id);
  const aChapters = sess.items.filter((i) => i.part === 'A').map((i) => order.indexOf(bio.get(i.qid).chapter));
  check(aChapters.every((v, k) => k === 0 || v >= aChapters[k - 1]), 'Teil A in Syllabus-Reihenfolge');
  const timerText = (await page.textContent('[data-testid="timer"]')).trim();
  check(/^(1:00:00|59:[0-5]\d)$/.test(timerText), `Timer läuft ab 60 min (${timerText})`);
  check((await page.textContent('[data-testid="counter"]')).trim() === 'A 1/40', 'Simulation startet mit „A 1/40“');
  await shot('18-simulation-timer');
  // zwei Fragen beantworten, dann Zeit fast ablaufen lassen
  for (let k = 0; k < 2; k++) {
    const q = bio.get((await sessionNow()).qid);
    await page.tap(`[data-testid="opt-${q.answer}"] .letter`);
    await page.tap('[data-testid="next"]');
  }
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('helixa:v1:session'));
    s.deadline = Date.now() + 1500;
    localStorage.setItem('helixa:v1:session', JSON.stringify(s));
  });
  await page.goto(BASE + '#/s/biology');
  await page.goto(BASE + '#/quiz');
  await page.waitForSelector('[data-testid="score"]', { timeout: 6000 });
  check((await page.textContent('main')).includes('Zeit ist abgelaufen'), 'Zeitablauf beendet die Simulation mit Hinweis');
  check((await page.textContent('[data-testid="score"]')).trim() === '2 / 45', 'nach Zeitablauf: 2 / 45 (unbeantwortet = falsch)');
  prog = await progressNow();
  const boxAfter = Object.keys(prog.errorBox.biology).length;
  check(boxAfter === 0, `nie beantwortete Fragen landen nach Zeitablauf nicht in der Fehlerkiste (${boxAfter})`);
  await shot('19-zeit-abgelaufen');

  // Chemie-Simulation: 40 + 4, Kombinationsfragen und Strukturbilder
  await page.goto(BASE + '#/s/chemistry/exam');
  await page.waitForSelector('[data-testid="start"]');
  await page.tap('[data-testid="start"]');
  await page.waitForSelector('[data-testid="counter"]');
  sess = await sessionNow();
  check(partCount('A') === 40 && partCount('B') === 4, `Chemie-Simulation: 40 MC + 4 Kurzantworten (${partCount('A')} + ${partCount('B')})`);
  const chemA = sess.items.filter((i) => i.part === 'A').map((i) => chem.get(i.qid));
  check(chemA.filter((q) => q.type === 'mc-combination').length >= 2, 'Chemie-Simulation enthält Kombinationsfragen');
  const firstOrganic = chemA.findIndex((q) => q.chapter.startsWith('O'));
  check(firstOrganic > 0 && chemA.slice(firstOrganic).every((q) => q.chapter.startsWith('O')), 'erst allgemeine, dann organische Chemie');
  const chemB = sess.items.filter((i) => i.part === 'B').map((i) => chem.get(i.qid).chapter);
  check(chemB[0] === 'C06' && chemB[1] === 'C08', `Teil B: Redox (C06), Gleichgewicht (C08), dann organisch (${chemB.join(', ')})`);

  // ---------- Phase b: Auswertung erst am Ende ----------
  console.log('Auswertung am Ende');
  await page.goto(BASE + '#/settings');
  await page.waitForSelector('[data-testid="export"]');
  await page.tap('[data-testid="chip-feedback-end"]');
  await page.waitForTimeout(150);
  check((await page.evaluate(() => JSON.parse(localStorage.getItem('helixa:v1:settings')).mcFeedback)) === 'end', 'Einstellung „Auswertung: Am Ende“ gespeichert');
  await page.goto(BASE + '#/s/chemistry/short');
  await page.waitForSelector('[data-testid="start"]');
  await page.tap('[data-testid="chip-count-0"]');
  await page.tap('[data-testid="start"]');
  await page.waitForSelector('[data-testid="counter"]');
  check((await page.$('[data-testid="check"]')) === null, 'Kurzantworten am Ende: kein „Prüfen“ während des Durchgangs');
  await playThrough(chem);
  const pendingCount = await page.$$eval('[data-testid="pending"] .pending-item', (els) => els.length);
  check(pendingCount === 2, `Ergebnisseite: ${pendingCount} offene Selbstbewertungen (Formeln/Strukturen)`);
  await shot('20-selbstbewertung-am-ende', true);
  await checkTapTargets('Ergebnis mit Selbstbewertung');
  await page.tap('[data-testid="pending"] [data-testid="rate-richtig"]');
  await page.waitForTimeout(150);
  check((await page.$$('[data-testid="pending"] .pending-item')).length === 1, 'Selbstbewertung auf der Ergebnisseite übernommen');

  await page.goto(BASE + '#/s/chemistry/mc');
  await page.waitForSelector('[data-testid="start"]');
  await page.tap('[data-testid="chip-count-10"]');
  await page.tap('[data-testid="start"]');
  await page.waitForSelector('[data-testid="counter"]');
  check((await page.textContent('[data-testid="counter"]')).trim() === 'A 1/10', 'Nur MC mit 10 Fragen: „A 1/10“');
  const q0 = chem.get((await sessionNow()).qid);
  await page.tap(`[data-testid="opt-${q0.answer}"] .letter`);
  await page.waitForTimeout(150);
  check((await page.$('.feedback')) === null && (await page.$('.option.is-correct')) === null, 'MC am Ende: keine Lösung nach dem Antippen');
  await shot('21-mc-ohne-feedback');
  await page.goto(BASE + '#/settings');
  await page.tap('[data-testid="chip-feedback-instant"]');

  // ---------- Phase b: Nach Kapitel ----------
  console.log('Nach Kapitel');
  await page.goto(BASE + '#/s/chemistry/chapters/C06');
  await page.waitForSelector('[data-testid="start"]');
  check(await page.$eval('[data-chapter="C06"]', (el) => el.checked), '„Mehr Fragen“-Link wählt das Kapitel vor (C06)');
  await page.tap('label.chapter-row:has([data-chapter="O03"])');
  await page.tap('[data-testid="chip-parts-A"]');
  const startText = (await page.textContent('[data-testid="start"]')).trim();
  const expected = [...chem.values()].filter((q) => q.part === 'A' && ['C06', 'O03'].includes(q.chapter)).length;
  check(startText === `${expected} Fragen starten`, `Kapitelwahl C06 + O03, nur MC: „${startText}“ (erwartet ${expected})`);
  await shot('22-kapitelwahl');
  await checkTapTargets('Kapitelwahl');
  await page.tap('[data-testid="start"]');
  await page.waitForSelector('[data-testid="counter"]');
  sess = await sessionNow();
  check(sess.items.every((i) => ['C06', 'O03'].includes(chem.get(i.qid).chapter) && i.part === 'A'), 'nur Fragen aus den gewählten Kapiteln');
  await playThrough(chem);
  await page.goto(BASE + '#/s/chemistry/chapters');
  await page.waitForSelector('[data-chapter="C06"]');
  check((await page.$$('.chapter-row .pbar')).length >= 2, 'Fortschritt pro Kapitel wird angezeigt');

  // ---------- Phase b: Export / Zurücksetzen / Import ----------
  console.log('Export & Import');
  await page.goto(BASE + '#/settings');
  await page.waitForSelector('[data-testid="export"]');
  await checkTapTargets('Einstellungen');
  await shot('23-einstellungen', true);
  const before = await progressNow();
  const [download] = await Promise.all([page.waitForEvent('download'), page.tap('[data-testid="export"]')]);
  const exportPath = join(SHOTS, '..', 'export-test.json');
  await download.saveAs(exportPath);
  const exported = JSON.parse(readFileSync(exportPath, 'utf8'));
  check(exported.app === 'helixa' && Object.keys(exported.progress.stats).length === Object.keys(before.stats).length, 'Export enthält den Fortschritt');
  await page.tap('[data-testid="reset"]');
  await page.waitForSelector('[data-testid="settings-msg"]');
  check(Object.keys((await progressNow())?.stats ?? {}).length === 0, 'Zurücksetzen löscht den Fortschritt');
  await page.setInputFiles('[data-testid="import"]', exportPath);
  await page.waitForFunction(() => document.querySelector('[data-testid="settings-msg"]')?.textContent.includes('Importiert'), null, { timeout: 3000 }).catch(() => {});
  const after = await progressNow();
  check(Object.keys(after.stats).length === Object.keys(before.stats).length, `Import stellt den Fortschritt wieder her (${Object.keys(after.stats).length} Fragen)`);
  rmSync(exportPath, { force: true });

  // ---------- Phase c: Glossar ----------
  console.log('Glossar');
  const glossary = JSON.parse(readFileSync(join(ROOT, 'public/data/glossary.json'), 'utf8'));
  const glIds = new Set(glossary.map((g) => g.id));
  const usedTerms = new Set([...bio.values(), ...chem.values()].flatMap((q) => q.glossary ?? []));
  const missingTerms = [...usedTerms].filter((t) => !glIds.has(t));
  check(missingTerms.length === 0, `jeder markierte Begriff hat einen Glossareintrag (${usedTerms.size} Begriffe)${missingTerms.length ? ': ' + missingTerms.join(', ') : ''}`);

  // Tastatur: Begriff in der Frage mit Enter öffnen, Fokus bleibt im Fenster, Esc schließt
  await page.goto(BASE + '#/s/chemistry');
  await page.waitForSelector('[data-testid="start-test-1"]');
  await page.tap('[data-testid="start-test-1"]');
  await page.waitForSelector('[data-testid="counter"]');
  let stemTerm = null;
  for (let i = 0; i < 10 && !stemTerm; i++) {
    stemTerm = await page.$('.q-stem .term');
    if (!stemTerm) {
      await page.tap('[data-testid="next"]');
      await page.waitForTimeout(50);
    }
  }
  check(!!stemTerm, 'Chemie: Frage mit Glossarbegriff im Fragetext gefunden');
  const stemTermId = await stemTerm.getAttribute('data-term');
  await stemTerm.focus();
  await page.keyboard.press('Enter');
  await page.waitForSelector('.gl-host.is-open [data-testid="glossary-def"]');
  const dlg = await page.$eval('.gl-sheet', (el) => ({ role: el.getAttribute('role'), modal: el.getAttribute('aria-modal'), label: document.getElementById(el.getAttribute('aria-labelledby'))?.textContent }));
  check(dlg.role === 'dialog' && dlg.modal === 'true' && !!dlg.label, `Glossar-Fenster ist ein beschrifteter Dialog („${dlg.label}“)`);
  check(await page.evaluate(() => document.getElementById('app').inert), 'Hintergrund ist gesperrt, solange das Fenster offen ist');
  await shot('25-glossar-fenster');
  await checkTapTargets('Glossar-Fenster');
  for (let i = 0; i < 12; i++) await page.keyboard.press('Tab');
  check(await page.evaluate(() => !!document.activeElement?.closest('.gl-sheet')), 'Tab bleibt im Glossar-Fenster (Fokusfalle)');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.gl-host', { state: 'hidden' });
  check((await page.evaluate(() => document.activeElement?.dataset.term)) === stemTermId, 'Esc schließt, Fokus kehrt zum Begriff zurück');

  // Verwandter Begriff, Zurück, Sprache, Hintergrund-Tipp schließt
  const withRelated = glossary.find((g) => g.related?.length && g.subjects.includes('chemistry') && g.chapters.length);
  // Testbegriff mit verwandten Einträgen in den Fragetext setzen (die Ansicht rendert beim Antworten neu)
  const probe = () =>
    page.evaluate((id) => {
      const s = document.createElement('span');
      s.className = 'term';
      s.dataset.term = id;
      s.id = 'probe-term';
      s.textContent = id;
      document.querySelector('.q-stem').append(s);
    }, withRelated.id);
  await probe();
  await page.tap('#probe-term');
  await page.waitForSelector('.gl-host.is-open [data-testid="glossary-def"]');
  const firstTitle = (await page.textContent('#gl-title')).trim();
  await page.tap('.gl-related [data-term]');
  await page.waitForFunction((t) => document.getElementById('gl-title')?.textContent.trim() !== t, firstTitle);
  check((await page.$('[data-gl-back]')) !== null, `verwandter Begriff öffnet sich im Fenster (${firstTitle} → ${(await page.textContent('#gl-title')).trim()})`);
  await page.tap('[data-gl-back]');
  await page.waitForFunction((t) => document.getElementById('gl-title')?.textContent.trim() === t, firstTitle);
  check(true, 'Zurück-Pfeil führt zum vorigen Begriff');
  const deText = (await page.textContent('[data-testid="glossary-def"]')).trim();
  await page.tap('[data-testid="glossary-lang"]');
  await page.waitForFunction(() => document.querySelector('[data-testid="glossary-def"]')?.getAttribute('lang') === 'en');
  const enText = (await page.textContent('[data-testid="glossary-def"]')).trim();
  check(enText !== deText && enText.length > 40, 'Erklärung lässt sich auf Englisch umschalten');
  await page.tap('.gl-backdrop', { position: { x: 30, y: 30 } });
  await page.waitForSelector('.gl-host', { state: 'hidden' });
  check(true, 'Tipp neben das Fenster schließt es');

  // „Mehr Fragen“ aus einem angefangenen Durchgang: Kapitelwahl mit Vorauswahl, Rückfrage vor dem Neustart
  const firstQ = chem.get((await sessionNow()).qid);
  if (firstQ.part === 'A') await page.tap(`[data-testid="opt-${firstQ.answer}"] .letter`);
  await probe();
  await page.tap('#probe-term');
  await page.waitForSelector('[data-testid="glossary-more"]');
  const moreHref = await page.getAttribute('[data-testid="glossary-more"]', 'href');
  await page.tap('[data-testid="glossary-more"]');
  await page.waitForSelector('[data-testid="start"]');
  const preChapters = moreHref.split('/').pop().split(',');
  const checkedChapters = await page.$$eval('[data-chapter]', (els) => els.filter((e) => e.checked).map((e) => e.dataset.chapter));
  check(
    preChapters.length > 0 && preChapters.every((c) => checkedChapters.includes(c)) && checkedChapters.length === preChapters.length,
    `„Mehr Fragen zu diesem Thema“ wählt die Kapitel vor (${checkedChapters.join(', ')})`,
  );
  check(
    await page.waitForSelector('.gl-host', { state: 'hidden', timeout: 1500 }).then(() => true, () => false),
    'Fenster schließt beim Seitenwechsel',
  );
  const dialogsBefore = dialogs.length;
  await page.tap('[data-testid="start"]');
  await page.waitForSelector('[data-testid="counter"]');
  check(dialogs.slice(dialogsBefore).some((m) => m.includes('angefangenen Durchgang')), 'Rückfrage, bevor ein angefangener Durchgang ersetzt wird');
  sess = await sessionNow();
  check(sess.items.every((i) => preChapters.includes(chem.get(i.qid).chapter)), 'neuer Durchgang enthält nur Fragen aus diesen Kapiteln');

  // Glossar-Seite über das Menü
  await page.goto(BASE + '#/');
  await page.waitForSelector('#menu-btn');
  await page.tap('#menu-btn');
  await page.tap('#drawer a[href="#/glossary"]');
  await page.waitForSelector('[data-testid="glossary-search"]');
  await page.waitForSelector('#drawer[aria-hidden="true"]', { state: 'attached' });
  await page.waitForTimeout(400); // Menü fertig ausgeblendet
  check((await page.textContent('[data-testid="glossary-count"]')).trim() === `${glossary.length} Begriffe`, `Glossar-Seite listet alle ${glossary.length} Begriffe`);
  await shot('26-glossar-seite');
  await checkTapTargets('Glossar-Seite');
  await page.fill('[data-testid="glossary-search"]', 'Osmose');
  await page.waitForFunction(() => document.querySelector('[data-testid="glossary-count"]')?.textContent.includes('Treffer'));
  const firstHit = await page.getAttribute('.gl-items .gl-item', 'data-term');
  check(firstHit === 'osmosis', `Suche nach dem deutschen Wort „Osmose“ findet „osmosis“ zuerst (${firstHit})`);
  await page.fill('[data-testid="glossary-search"]', 'kovalent');
  await page.waitForFunction(() => document.querySelector('[data-testid="glossary-count"]')?.textContent.includes('kovalent'));
  check((await page.$$('.gl-item')).length > 0, 'Suche findet auch Begriffe über die Erklärung');
  await page.fill('[data-testid="glossary-search"]', 'xyzqq');
  await page.waitForSelector('.gl-list .empty');
  check(true, 'keine Treffer → Hinweis');
  await page.fill('[data-testid="glossary-search"]', '');
  await page.waitForFunction((n) => document.querySelector('[data-testid="glossary-count"]')?.textContent.trim() === `${n} Begriffe`, glossary.length);
  await page.tap('[data-testid="chip-glfilter-chemistry"]');
  const chemCount = glossary.filter((g) => g.subjects.includes('chemistry')).length;
  check((await page.textContent('[data-testid="glossary-count"]')).trim() === `${chemCount} Begriffe`, `Filter „Chemie“ zeigt ${chemCount} Begriffe`);
  await page.tap('[data-testid="chip-glfilter-all"]');
  await page.tap('.az-btn[data-letter="M"]');
  await page.waitForTimeout(150);
  const mTop = await page.$eval('#gl-letter-M', (el) => el.getBoundingClientRect().top);
  check(mTop >= 0 && mTop < 200, `A–Z springt zum Buchstaben M (oben bei ${Math.round(mTop)} px)`);
  await page.fill('[data-testid="glossary-search"]', 'osmosis');
  await page.waitForSelector('[data-testid="gl-item-osmosis"]');
  await page.tap('[data-testid="gl-item-osmosis"]');
  await page.waitForSelector('.gl-host.is-open [data-testid="glossary-more"]');
  check((await page.textContent('#gl-title')).trim() === 'osmosis', 'Tipp auf einen Eintrag öffnet das Glossar-Fenster');
  {
    const ety = (await page.textContent('[data-testid="glossary-etym"]')).replace(/\s+/g, ' ').trim();
    check(/^\(griech\. ὠσμός ōsmós ‚Stoß, Schub‘\)$/.test(ety), `Wortherkunft in Klammern: „${ety}“`);
    const font = await page.$eval('.gl-etym', (el) => getComputedStyle(el).fontFamily);
    check(/serif/i.test(font) && !/Inter/.test(font), 'Wortherkunft in eigener Serifenschrift');
  }
  await shot('27-glossar-osmose');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.gl-host', { state: 'hidden' });
  // Suche findet auch Ursprungswörter (lat. cellula → cell)
  await page.fill('[data-testid="glossary-search"]', 'Kämmerchen');
  await page.waitForSelector('[data-testid="gl-item-cell"]');
  check(true, 'Suche nach Bedeutung des Ursprungsworts („Kämmerchen“) findet „cell“');
  await page.fill('[data-testid="glossary-search"]', 'golgi');
  await page.tap('[data-testid="gl-item-golgi-apparatus"]');
  await page.waitForSelector('.gl-host.is-open .gl-ety-note');
  check(/Camillo Golgi/.test(await page.textContent('.gl-ety-note')), 'Namensgeber wird genannt (Golgi)');
  await shot('27b-glossar-golgi');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.gl-host', { state: 'hidden' });

  // Desktop: Popover neben dem Begriff statt Bottom Sheet
  {
    const desk = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: 1 });
    const dp = await desk.newPage();
    dp.on('pageerror', (e) => errors.push('Desktop: ' + String(e)));
    await dp.goto(BASE + '#/s/biology');
    await dp.click('[data-testid="start-test-1"]');
    const t = await dp.waitForSelector('.q-stem .term');
    await t.click();
    await dp.waitForSelector('.gl-host.is-open.is-popover [data-testid="glossary-def"]');
    await dp.waitForTimeout(250);
    const geo = await dp.evaluate(() => {
      const s = document.querySelector('.gl-sheet').getBoundingClientRect();
      const o = document.querySelector('.q-stem .term').getBoundingClientRect();
      return { w: s.width, nearTerm: s.top >= o.bottom || s.bottom <= o.top, inView: s.top >= 0 && s.bottom <= innerHeight };
    });
    check(geo.w <= 400 && geo.nearTerm && geo.inView, `Desktop: Popover am Begriff (${Math.round(geo.w)} px breit)`);
    await dp.screenshot({ path: join(SHOTS, '28-glossar-desktop.png') });
    await desk.close();
  }

  // ---------- Phase d: Seite „Strukturformeln“ ----------
  console.log('Seite Strukturformeln');
  const molIndex = JSON.parse(readFileSync(join(ROOT, 'public/data/molecules/index.json'), 'utf8'));
  const shown = Object.entries(molIndex).filter(([, m]) => m.kind === 'molecule' && !m.exam);
  await page.goto(BASE + '#/s/chemistry');
  await page.tap('[data-testid="mode-molecules"]');
  await page.waitForSelector('[data-testid="molecule-count"]');
  check((await page.textContent('[data-testid="molecule-count"]')).includes(String(shown.length)), `Übersicht listet ${shown.length} Moleküle (ohne Prüfungsmoleküle)`);
  const examTiles = await page.$$eval('.mol-tile', (els, ids) => els.filter((e) => ids.includes(e.dataset.molInfo)).length, Object.keys(molIndex).filter((k) => molIndex[k].exam));
  check(examTiles === 0, 'keine Moleküle aus den Mustertests in der Übersicht');
  await page.waitForSelector('.mol-tile svg');
  await shot('32-strukturformeln');
  await checkTapTargets('Strukturformeln');
  await page.fill('[data-testid="molecule-search"]', 'C3H6O');
  await page.waitForFunction(() => document.querySelector('[data-testid="molecule-count"]')?.textContent.includes('Treffer'));
  const hits = await page.$$eval('.mol-tile', (els) => els.map((e) => e.dataset.molInfo));
  check(hits.length > 0 && hits.every((id) => /prop|acetone/.test(id)), `Suche nach Summenformel „C3H6O“ (${hits.join(', ')})`);
  await page.fill('[data-testid="molecule-search"]', '');
  await page.waitForFunction(() => document.querySelector('[data-testid="molecule-count"]')?.textContent.endsWith('Moleküle'));
  await page.tap('[data-testid="chip-molch-O09"]');
  // Kacheln laden ihre Zeichnung erst, wenn sie in die Nähe des Bildschirms kommen
  await page.$eval('[data-testid="mol-tile-alpha-maltose"]', (el) => el.scrollIntoView({ block: 'center' }));
  await page.waitForSelector('[data-testid="mol-tile-alpha-maltose"] svg');
  check(true, 'Zeichnungen laden beim Scrollen nach');
  await page.tap('[data-testid="mol-tile-alpha-maltose"] .mol-tile-name');
  await page.waitForSelector('[data-testid="molecule-formula"]');
  check((await page.textContent('[data-testid="molecule-formula"]')).replace(/\s/g, '') === 'C12H22O11', 'Maltose: Molekül-Fenster mit C₁₂H₂₂O₁₁');
  await shot('33-maltose');
  await page.tap('.gl-sheet .fg[data-fg="glycosidic"]');
  await page.waitForSelector('[data-gl-back]');
  check(/glycosidic/i.test(await page.textContent('#gl-title')), 'Tipp auf die O-Brücke öffnet „glycosidic bond“ (mit Zurück)');
  await page.tap('[data-gl-back]');
  await page.waitForSelector('[data-testid="molecule-formula"]');
  check(true, 'Zurück führt wieder zum Molekül');
  await page.keyboard.press('Escape');
  await page.waitForSelector('.gl-host', { state: 'hidden' });

  // ---------- Tap-Flächen & Kontrast ----------
  console.log('Barrierefreiheit');
  await checkTapTargets('Chemie B2');
  const tokens = readFileSync(join(ROOT, 'src/styles/tokens.css'), 'utf8');
  const v = (name) => (new RegExp(`--${name}:\\s*(#[0-9a-fA-F]{6})`).exec(tokens) || [])[1];
  const pairs = [
    ['Text auf Weiß', v('c-text'), '#ffffff'],
    ['Grauer Text auf Weiß', v('c-text-muted'), '#ffffff'],
    ['Weiß auf Teilweise', '#ffffff', v('c-partial')],
    ['Weiß auf Primär', '#ffffff', v('c-primary')],
    ['Weiß auf Grün', '#ffffff', v('c-success')],
    ['Weiß auf Rost', '#ffffff', v('c-error')],
    ['Akzent auf Weiß', v('c-accent'), '#ffffff'],
    ['Weiß auf Header', '#ffffff', v('c-header')],
  ];
  for (const [name, fg, bg] of pairs) {
    if (!fg || !bg) {
      check(false, `Kontrast ${name}: Farbe nicht gefunden`);
      continue;
    }
    const c = contrast(fg, bg);
    check(c >= 4.5, `Kontrast ${name} ${fg}/${bg}: ${c.toFixed(2)} : 1 (≥ 4.5)`);
  }

  check(errors.length === 0, `keine JS-/Konsolenfehler${errors.length ? ': ' + errors.join(' | ') : ''}`);
} catch (e) {
  failures++;
  console.error('Abbruch:', e);
  await shot('zz-fehler', true).catch(() => {});
} finally {
  await browser.close();
  stopServer();
}

console.log(`\n${passes} bestanden, ${failures} fehlgeschlagen · Screenshots: docs/screenshots/`);
process.exit(failures ? 1 : 0);
