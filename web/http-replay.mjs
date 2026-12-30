// Fetch only a visible case. A stale response cannot replace another day's
// chart. The static summary, page links and burst reader work independently.
import { validateHttpCase } from './http-case-model.mjs';

async function load(target) {
  const id = target.dataset.httpCase;
  target.textContent = 'Loading the case chart…';
  try {
    const url = new URL('./cases/' + id + '/record.json', import.meta.url);
    const [response, {renderHttpCase}] = await Promise.all([
      fetch(url, {redirect:'error', credentials:'omit'}), import('./http-case.mjs')
    ]);
    if (!response.ok) throw Error();
    const record = validateHttpCase(await response.json());
    if (record.id !== id) throw Error();
    renderHttpCase(target, record);
  } catch {
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.textContent = 'Retry chart';
    retry.onclick = () => load(target);
    target.replaceChildren('This chart is unavailable. ', retry);
  }
}

const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    observer.unobserve(entry.target);
    load(entry.target);
  }
}, {rootMargin:'180px'});
for (const target of document.querySelectorAll('[data-http-case]')) observer.observe(target);
