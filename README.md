# Helixa – Training für die Aufnahmeprüfung Medizin (Biologie & Chemie)

Inoffizielle, private Lernseite zur Vorbereitung auf die englischsprachige Aufnahmeprüfung
in Biologie und Chemie. Die Übungsläufe folgen dem Aufbau der veröffentlichten Mustertests.
Keine Verbindung zu einer Universität, kein Login, keine Datenübertragung: Der Lernfortschritt
bleibt im Browser (localStorage).

## Stand

| Phase | Inhalt | Status |
|---|---|---|
| a | Grundgerüst, Design, Testablauf mit allen Originalfragen (4 × Bio, 1 × Chemie) | ✅ |
| b | Modi (Simulation mit Timer, nur MC, nur Kurzantworten, nach Kapitel), Filter, Auswertung sofort/am Ende, Fehlerkiste, Fortschritt pro Kapitel, Export/Import | ✅ |
| c | Glossar: 274 antippbare Fachbegriffe (Bottom Sheet / Popover, DE/EN, verwandte Begriffe, „Mehr Fragen“), durchsuchbare Glossar-Seite | ✅ |
| d | Moleküle als SVG mit antippbaren funktionellen Gruppen | offen |
| e | Neue Fragen pro Kapitel (15 MC + 3 Kurzantworten) | offen |

Die Prüfungsanalyse, die als Maßstab für alle Fragen dient, steht in
[`docs/exam-analysis.md`](docs/exam-analysis.md).

## Entwicklung

```bash
npm install
npm run dev          # Entwicklungsserver, http://localhost:5173
npm run check        # Typprüfung + Datenprüfung + Unit-Tests
npm run build        # Produktions-Build nach dist/
npm run e2e          # Playwright-Test im iPhone-Viewport (nach build), Screenshots → docs/screenshots/
```

## Daten

Alle Inhalte liegen getrennt vom Code als JSON unter `public/data/` und werden zur Laufzeit geladen:

```
public/data/
  biology/   manifest.json  chapters/B01.json … B24.json  tests/test-1.json … test-4.json
  chemistry/ manifest.json  chapters/C01…C16.json, O01…O10.json  tests/test-1.json
  molecules/ *.svg
  glossary.json            (erzeugt, nicht von Hand bearbeiten)
```

- **Originalfragen** werden aus `data-src/originals/<fach>-test-N.base.json` (Fragen, Optionen,
  Lösung) und `.notes.json` (Erklärungen DE/EN, Glossar-Markierungen, Kurzantwort-Varianten)
  erzeugt: `npm run build:originals`. Neue Fragen in den Kapiteldateien bleiben dabei erhalten.
- **Glossar:** Quelltexte in `data-src/glossary/*.json`, ein Eintrag je Begriff:
  `{ "id", "en", "de", "def": { "de", "en" }, "formula"?, "related"?: [ids] }`.
  `npm run build:glossary` ergänzt Fach, Kapitel und Häufigkeit aus den Fragen und schreibt
  `public/data/glossary.json`. Jede `[[id]]`-Markierung braucht einen Eintrag (prüft `validate`).
- **Strukturbilder** im Prüfungsstil: `npm run build:svgs` (`tools/build-handmade-svgs.ts`).
- **Prüfung aller Daten:** `npm run validate` (Schema, genau eine Lösung pro MC-Frage,
  Erklärung für jeden Distraktor, Markup, Verweise auf Moleküle, Test-Manifeste).
  Mit `-- --stats` zusätzlich der Fortschritt pro Kapitel.

### Text-Markup in Fragen und Erklärungen

| Markup | Ergebnis |
|---|---|
| `[[osmosis]]`, `[[golgi-apparatus\|Golgi apparatus]]` | antippbarer Glossarbegriff |
| `$H2SO4$`, `$Fe^3+$`, `$2CO(g) + O2(g) <=> 2CO2(g)$` | Formel mit Tief-/Hochstellung und Pfeilen |
| `$^{35}_{17}Cl$`, `$sp^{3}$`, `$K_{c}$` | Isotop, explizite Hoch-/Tiefstellung |
| `{{mol:id}}` | Strukturformel aus `public/data/molecules/id.svg` |
| `**fett**` | Hervorhebung |

## Veröffentlichen

Die Seite ist rein statisch (`dist/`), alle Pfade sind relativ – sie läuft in jedem Unterordner.

### GitHub Pages

1. Repository auf GitHub anlegen und den Code nach `main` pushen.
2. Auf GitHub: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. Jeder Push auf `main` prüft die Daten, testet, baut und veröffentlicht
   (`.github/workflows/deploy.yml`). Die Adresse steht danach unter Settings → Pages.
   Solange Pages ausgeschaltet ist, laufen nur Prüfungen und Build; nach dem Einschalten unter
   **Actions → Deploy to GitHub Pages → Run workflow** einmal von Hand starten.

Hinweis: Mit einem kostenlosen GitHub-Konto funktioniert Pages nur für **öffentliche** Repositories.
Für ein privates Repository Netlify verwenden.

### Netlify

1. Auf netlify.com **Add new site → Import an existing project** und das Repository wählen.
2. Build-Einstellungen werden aus `netlify.toml` übernommen (Build `npm run build`, Ordner `dist`).
3. Optional unter **Site configuration → Access control** ein Passwort setzen (je nach Netlify-Tarif).

Alternativ ohne Git: `npm run build` und den Ordner `dist/` per Drag & Drop auf
app.netlify.com/drop ziehen.

Die Seite setzt `noindex`, damit sie nicht in Suchmaschinen erscheint.

## Quellen

Originalfragen und Lösungen stammen aus den öffentlich zugänglichen Mustertests und Syllabi für die
Aufnahmeprüfung (Biologie: 4 Tests, Chemie: 1 Test). Offensichtliche Tippfehler wurden korrigiert;
Abweichungen vom Lösungsblatt sind in der jeweiligen Frage vermerkt (siehe `docs/exam-analysis.md`).
