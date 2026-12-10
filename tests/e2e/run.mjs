/**
 * End-to-End-Test im iPhone-Viewport (390×844) mit Playwright.
 *
 *   npm run build && npm run e2e            (Screenshots → docs/screenshots/)
 *
 * Nutzt ein vorhandenes Playwright (lokal oder global installiert); PLAYWRIGHT_MODULE kann einen Pfad vorgeben.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, readdirSync, readFileSync } from 'node:fs';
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
page.on('dialog', (d) => d.accept());
const shot = (name, full = false) => page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: full });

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

  // ---------- Biologie Mustertest 1 komplett ----------
  console.log('Biologie Mustertest 1');
  const bio = loadQuestions('biology');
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
      await termInOption.tap();
      const checkedCount = await page.$$eval('.option[aria-checked="true"]', (els) => els.length);
      check(checkedCount === 0, `Frage A${i + 1}: Tipp auf Glossarbegriff wählt keine Antwort`);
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
  await page.tap('[data-testid="opt-D"] .letter');
  await page.waitForSelector('.feedback');
  check(await page.$eval('[data-testid="opt-D"]', (el) => el.classList.contains('is-correct')), 'A27: Markownikow-Produkt (d) richtig');
  await jump(38);
  check((await page.$$('.q-figure svg')).length === 1, 'A39: Haworth-Projektion als SVG');
  await shot('14-chemie-a39-haworth', true);
  await jump(40);
  check((await page.$$('[data-field]')).length === 2, 'B1: zwei Antwortfelder (Reduktions-/Oxidationsmittel)');
  const f = await page.$$('[data-field]');
  await f[0].fill('CH₄');
  await f[1].fill('cl2');
  await page.tap('[data-testid="check"]');
  await page.waitForSelector('.feedback');
  check((await page.textContent('.feedback')).toLowerCase().includes('richtig'), 'B1: „CH₄“ und „cl2“ werden als richtig erkannt');
  await shot('15-chemie-b1', true);
  await jump(41);
  await page.tap('[data-testid="check"]');
  await page.waitForSelector('[data-testid="rate-teilweise"]');
  check(true, 'B2: Musterlösung + Selbstbewertung richtig/teilweise/falsch');
  await shot('16-chemie-b2-selbstbewertung', true);

  // ---------- Tap-Flächen & Kontrast ----------
  console.log('Barrierefreiheit');
  const small = await page.$$eval('button, a, .option, input, textarea', (els) =>
    els
      .filter((e) => {
        if (e.offsetParent === null || e.classList.contains('term') || e.closest('.site-footer')) return false;
        const r = e.getBoundingClientRect();
        return r.right > 0 && r.left < innerWidth; // ausgeblendete Elemente (Skip-Link) nicht mitzählen
      })
      .map((e) => {
        const r = e.getBoundingClientRect();
        return { tag: e.tagName, cls: e.className, h: Math.round(r.height), w: Math.round(r.width), txt: (e.textContent || '').trim().slice(0, 20) };
      })
      .filter((r) => r.h < 44 || r.w < 44),
  );
  check(small.length === 0, `alle Tap-Ziele ≥ 44 px${small.length ? ': ' + JSON.stringify(small) : ''}`);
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
