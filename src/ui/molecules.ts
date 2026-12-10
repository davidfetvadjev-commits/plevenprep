const BASE = `${import.meta.env.BASE_URL}data/molecules/`;
const cache = new Map<string, Promise<string>>();

function fetchSvg(id: string): Promise<string> {
  let p = cache.get(id);
  if (!p) {
    p = fetch(`${BASE}${id}.svg`).then((r) => (r.ok ? r.text() : Promise.reject(new Error(id))));
    p.catch(() => cache.delete(id));
    cache.set(id, p);
  }
  return p;
}

/**
 * Name, Stoffklasse und Summenformel eines Moleküls verraten in einer Frage oft die Lösung.
 * Deshalb gibt es sie in einer Frage erst, wenn sie beantwortet ist (die Karte trägt bis dahin
 * data-mol-locked). Funktionelle Gruppen bleiben immer antippbar (Glossar).
 */
export function moleculeInfoAllowed(el: Element): boolean {
  return !el.closest('[data-mol-locked]');
}

/**
 * Füllt alle Platzhalter [data-mol] im Bereich mit dem passenden SVG.
 * Die Zeichnung wird als Gruppe mit Beschreibung ausgezeichnet; die Gruppen darin sind
 * eigene Schaltflächen (Tastatur: Tab, Enter). Ist die Molekül-Info erlaubt, ist auch das
 * ganze Molekül per Tastatur erreichbar.
 */
export async function hydrateMolecules(root: ParentNode): Promise<void> {
  const nodes = [...root.querySelectorAll<HTMLElement>('[data-mol]:not([data-loaded])')];
  await Promise.all(
    nodes.map(async (el) => {
      el.dataset.loaded = '1';
      try {
        const text = await fetchSvg(el.dataset.mol!);
        // Nur SVG aus dem eigenen Datenordner; Skripte werden nicht ausgeführt (innerHTML).
        el.innerHTML = text.replace(/<script[\s\S]*?<\/script>/gi, '');
        const svg = el.querySelector('svg');
        if (!svg) return;
        // In Fragen und im Glossar etwas größer als die Grundgröße (15 px Schrift), höchstens volle Breite
        const scale = el.closest('.q-figure') ? 1.3 : el.closest('.gl-sketch') ? 1.15 : el.closest('.option') ? 1.1 : 1;
        const w = Number(svg.getAttribute('width'));
        if (scale !== 1 && w) svg.style.width = `min(100%, ${Math.round(w * scale)}px)`;
        const desc = svg.getAttribute('aria-label') ?? '';
        const isScheme = svg.hasAttribute('data-scheme');
        el.removeAttribute('role');
        el.removeAttribute('aria-label');
        svg.setAttribute('role', 'group');
        svg.setAttribute('aria-label', isScheme ? desc : `Strukturformel. ${desc}`);
        if (moleculeInfoAllowed(el)) {
          const targets = isScheme ? [...svg.querySelectorAll<SVGElement>('[data-mol-info]')] : [svg];
          for (const t of targets) {
            t.setAttribute('tabindex', '0');
            t.setAttribute('aria-roledescription', 'Molekül');
            if (!isScheme) t.setAttribute('aria-label', `Strukturformel – Enter zeigt Name und Summenformel. ${desc}`);
            else t.setAttribute('aria-label', 'Molekül im Schema – Enter zeigt Name und Summenformel');
          }
          svg.classList.add('is-info');
        }
      } catch {
        el.textContent = `[${el.dataset.mol}]`;
      }
    }),
  );
}
