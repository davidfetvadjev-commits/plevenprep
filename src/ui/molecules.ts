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

/** Füllt alle Platzhalter [data-mol] im Bereich mit dem passenden SVG. */
export async function hydrateMolecules(root: ParentNode): Promise<void> {
  const nodes = [...root.querySelectorAll<HTMLElement>('[data-mol]:not([data-loaded])')];
  await Promise.all(
    nodes.map(async (el) => {
      el.dataset.loaded = '1';
      try {
        const svg = await fetchSvg(el.dataset.mol!);
        // Nur SVG aus dem eigenen Datenordner; Skripte werden nicht ausgeführt (innerHTML).
        el.innerHTML = svg.replace(/<script[\s\S]*?<\/script>/gi, '');
        // Beschreibung aus dem SVG als zugänglichen Namen übernehmen (Screenreader, Optionen)
        const title = el.querySelector('svg > title')?.textContent;
        if (title) el.setAttribute('aria-label', title);
        el.querySelector('svg')?.setAttribute('aria-hidden', 'true');
      } catch {
        el.textContent = `[${el.dataset.mol}]`;
      }
    }),
  );
}
