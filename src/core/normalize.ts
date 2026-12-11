import { plainText } from './markup';
import type { Question, Score, ShortField } from './types';

const SUB = '₀₁₂₃₄₅₆₇₈₉';
const SUP = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** Vereinheitlicht eine Freitext-Antwort für den Vergleich. */
export function normalize(input: string): string {
  let s = plainText(input).normalize('NFKC').toLowerCase();
  // Formel-Notation der Eingabe/Musterlösung: I^{A} → ia, K_{c} → kc, I^A → ia
  s = s.replace(/[\^_]\{([^}]*)\}/g, '$1').replace(/\^(?=[a-z0-9])/g, '');
  // NFKC wandelt ₂/² bereits in Ziffern – für ältere Engines zusätzlich explizit:
  s = s.replace(/[₀-₉]/g, (c) => String(SUB.indexOf(c))).replace(/[⁰-⁹]/g, (c) => String(SUP.indexOf(c)));
  s = s
    .replace(/[⁺]/g, '+')
    .replace(/[⁻−–—‐]/g, '-')
    .replace(/[→⟶]/g, '->')
    .replace(/[⇄⇌↔]/g, '<=>')
    .replace(/[’‘`´]/g, "'")
    .replace(/ß/g, 'ss');
  // Satzzeichen am Rand und typische Füllwörter entfernen
  s = s.replace(/[.,;:!?"]+/g, ' ');
  s = s.replace(/\s+/g, ' ').trim();
  s = s.replace(/^(the|a|an|it is|it's|they are|called|in the|in)\s+/g, '');
  s = s.replace(/^(the|a|an)\s+/g, '');
  return s;
}

/** Kompaktform für Formeln: ohne Leerzeichen, Bindungsstriche, Punkte, Klammern um Zustände. */
export function compact(input: string): string {
  return normalize(input).replace(/[\s\-·*×()[\]]/g, '');
}

/** Einfache Singularisierung pro Wort (Hormones → hormone, glands → gland). */
function singular(s: string): string {
  return s
    .split(' ')
    .map((w) => (w.length > 4 && /[^s]s$/.test(w) ? w.slice(0, -1) : w.length > 5 && /ies$/.test(w) ? w.slice(0, -3) + 'y' : w))
    .join(' ');
}

export function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  const m = a.length;
  const n = b.length;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[n];
}

/** Toleranz für Tippfehler abhängig von der Länge des Zielworts. */
function tolerance(target: string): number {
  if (/\d/.test(target)) return 0; // Formeln/Zahlen: exakt
  if (target.length >= 10) return 2;
  if (target.length >= 5) return 1;
  return 0;
}

function phraseIn(haystack: string, needle: string): boolean {
  if (!needle) return false;
  const re = new RegExp(`(^|[^a-z0-9])${needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9])`);
  return re.test(haystack);
}

/** Entspricht die Antwort einer der akzeptierten Lösungen? */
export function matchesAccepted(answer: string, accepted: string[]): boolean {
  const a = normalize(answer);
  if (!a) return false;
  const ac = compact(answer);
  const as = singular(a);
  for (const acc of accepted) {
    const t = normalize(acc);
    if (!t) continue;
    if (a === t || as === singular(t) || ac === compact(acc)) return true;
    if (levenshtein(as, singular(t)) <= tolerance(t)) return true;
    // Antwort als ganzer Satz, der die Lösung enthält ("It is called the Golgi complex").
    // Bei Zahlen/Verhältnissen nur, wenn die Antwort keine weiteren Zahlen enthält (9:3:3:1 ≠ 3:1).
    const digits = (x: string) => (x.match(/\d+/g) ?? []).join(' ');
    if (/\d/.test(t) && digits(a) !== digits(t)) continue;
    if (a.length <= t.length + 40 && (phraseIn(a, t) || phraseIn(as, singular(t)))) return true;
  }
  return false;
}

/** Anteil der Schlüsselwort-Gruppen, die in der Antwort vorkommen (0…1). */
export function keywordFraction(answer: string, groups: string[][]): number {
  if (!groups.length) return 0;
  const a = normalize(answer);
  const as = singular(a);
  const words = as.split(' ');
  let hit = 0;
  for (const g of groups) {
    const found = g.some((kw) => {
      const k = normalize(kw);
      const ks = singular(k);
      if (phraseIn(a, k) || phraseIn(as, ks)) return true;
      // Formeln ohne Leerzeichen/Bindestriche vergleichen – nur bei ausreichend langen Schlüsseln,
      // sonst träfe z. B. das Allel „i“ jeden Text mit einem i.
      const kc = compact(kw);
      if (kc.length >= 3 && compact(answer).includes(kc)) return true;
      // Tippfehler-Toleranz bei Einzelwörtern
      return !k.includes(' ') && words.some((w) => w.length > 3 && levenshtein(w, ks) <= tolerance(ks));
    });
    if (found) hit++;
  }
  return hit / groups.length;
}

export function scoreField(answer: string, field: ShortField): number {
  if (field.accept && matchesAccepted(answer, field.accept)) return 1;
  if (field.keywords?.length) return keywordFraction(answer, field.keywords);
  return 0;
}

/** Automatische Bewertung einer Kurzantwort: 1 richtig, 0.5 teilweise, 0 falsch. */
export function scoreShort(q: Question, answers: string[]): Score {
  const fields = q.short?.fields ?? [];
  if (!fields.length) return 0;
  const parts = fields.map((f, i) => scoreField(answers[i] ?? '', f));
  const avg = parts.reduce((s, x) => s + x, 0) / parts.length;
  if (avg >= 0.999) return 1;
  if (avg <= 0) return 0;
  return 0.5;
}
