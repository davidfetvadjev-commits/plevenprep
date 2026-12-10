import { esc } from './dom';

/**
 * Rendert eine Formel-Notation (Inhalt von `$…$`) zu HTML mit Tief- und Hochstellung.
 *
 *  H2SO4        → H₂SO₄          (Ziffern nach Element/Klammer = Index)
 *  2H2 + O2     → 2H₂ + O₂       (führende Ziffern = Koeffizient)
 *  Fe^3+  SO4^2-→ Fe³⁺  SO₄²⁻
 *  ^{35}_{17}Cl → gestapeltes Isotopen-Symbol
 *  sp^{3}, I^{A}, 10^{-8}       explizite Hoch-/Tiefstellung
 *  CO2(g)       → CO₂₍g₎ (Aggregatzustände tiefgestellt)
 *  ->  <=>  <-  → →  ⇄  ←
 *  CH3-CH2-OH   → CH₃–CH₂–OH     (Bindestrich = Bindungsstrich)
 */
export function renderFormula(src: string): string {
  let out = '';
  let i = 0;
  // war das letzte Zeichen Teil eines Formel-Bausteins (Element, Klammer)? → Ziffer wird Index
  let afterAtom = false;

  const readBraced = (start: number): [string, number] => {
    // erwartet src[start] === '{'
    let depth = 0;
    let j = start;
    for (; j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') {
        depth--;
        if (depth === 0) break;
      }
    }
    return [src.slice(start + 1, j), j + 1];
  };

  const supText = (s: string) => esc(s).replace(/-/g, '−');

  while (i < src.length) {
    const c = src[i];
    const rest = src.slice(i);

    // Pfeile
    if (rest.startsWith('<=>')) {
      out += `${SP}⇄${SP}`;
      i += 3;
      afterAtom = false;
      continue;
    }
    if (rest.startsWith('->')) {
      out += `${SP}→${SP}`;
      i += 2;
      afterAtom = false;
      continue;
    }
    if (rest.startsWith('<-')) {
      out += `${SP}←${SP}`;
      i += 2;
      afterAtom = false;
      continue;
    }

    // Isotop: ^{A}_{Z}X
    const iso = /^\^\{([^}]*)\}_\{([^}]*)\}/.exec(rest);
    if (iso && !afterAtom) {
      out += `<span class="iso"><sup>${esc(iso[1])}</sup><sub>${esc(iso[2])}</sub></span>`;
      i += iso[0].length;
      continue;
    }

    if (c === '^') {
      if (src[i + 1] === '{') {
        const [inner, next] = readBraced(i + 1);
        out += `<sup>${supText(inner)}</sup>`;
        i = next;
      } else {
        // Ladung: ^3+  ^2-  ^+  ^-
        const m = /^\^(\d*[+-])/.exec(rest);
        if (m) {
          out += `<sup>${supText(m[1])}</sup>`;
          i += m[0].length;
        } else {
          out += '^';
          i++;
        }
      }
      afterAtom = false;
      continue;
    }

    if (c === '_' && src[i + 1] === '{') {
      const [inner, next] = readBraced(i + 1);
      out += `<sub>${esc(inner)}</sub>`;
      i = next;
      continue;
    }

    // Aggregatzustand
    const state = /^\((g|l|s|aq)\)/.exec(rest);
    if (state && afterAtom) {
      out += `<sub>(${state[1]})</sub>`;
      i += state[0].length;
      continue;
    }

    if (/[0-9]/.test(c)) {
      const m = /^[0-9]+/.exec(rest)!;
      out += afterAtom ? `<sub>${m[0]}</sub>` : m[0];
      i += m[0].length;
      continue;
    }

    if (/[A-Z]/.test(c)) {
      const m = /^[A-Z][a-z]?/.exec(rest)!;
      out += m[0];
      i += m[0].length;
      afterAtom = true;
      continue;
    }

    if (c === ')' || c === ']') {
      out += c;
      i++;
      afterAtom = true;
      continue;
    }

    if (c === '-') {
      // Bindungsstrich zwischen Gruppen
      out += '–';
      i++;
      afterAtom = false;
      continue;
    }

    if (c === '=') {
      out += '=';
      i++;
      afterAtom = false;
      continue;
    }

    out += c === ' ' ? SP : esc(c);
    // Kleinbuchstaben (z. B. "sp", "n") und Leerzeichen beenden einen Formelbaustein nicht immer;
    // nach Leerzeichen/+ beginnt aber ein neuer Term (Koeffizient möglich).
    if (c === ' ' || c === '+' || c === '(' || c === '[' || c === '·' || c === ',') afterAtom = false;
    i++;
  }
  // Umbruch nur zwischen Termen (an Leerzeichen), nie mitten in einer Formel wie CH₃–CH₂–COOH.
  const terms = out.split(SP).filter(Boolean);
  if (terms.length <= 1) return `<span class="formula">${terms[0] ?? ''}</span>`;
  return `<span class="formula is-multi">${terms.map((t) => `<span class="ft">${t}</span>`).join(' ')}</span>`;
}

/** Interner Platzhalter für Leerzeichen (erlaubte Umbruchstellen) */
const SP = '\u0001';
