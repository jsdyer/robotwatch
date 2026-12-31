import {drawCase, releasedCases} from './distributed-case.mjs'

// Dated records are embedded by the validated offline build. Interacting with
// the chapter never fetches a public API or calls the private counter.
function render(target) {
  try {
    const body = JSON.parse(target.dataset.distributedCase)
    const [row] = releasedCases({version: 1, cases: [body]})
    drawCase(target, row)
  } catch {
    target.textContent = 'The published chart could not be verified.'
  }
}
const observer = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (!isIntersecting) continue
    observer.unobserve(target)
    render(target)
  }
}, {rootMargin: '120px'})
for (const target of document.querySelectorAll('[data-distributed-case]')) observer.observe(target)
