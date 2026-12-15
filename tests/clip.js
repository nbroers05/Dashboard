// Paste in the browser console (or run through the browser pane): every visible tile, appointment or button whose
// content is cut off. An empty list is good.
[...document.querySelectorAll('.card, .tile, .dx-ev, .dx-scroll, button, dialog[open] *')].filter((e) => {
  if (!e.getClientRects().length || !e.clientWidth || e.closest('[aria-hidden="true"]')) return false;
  const s = getComputedStyle(e), cuts = (v) => v === 'hidden' || v === 'clip';
  if (s.textOverflow === 'ellipsis') return false;
  return (cuts(s.overflowY) && e.scrollHeight > e.clientHeight + 1) || (cuts(s.overflowX) && e.scrollWidth > e.clientWidth + 1);
}).map((e) => `${e.id || e.className || e.tagName}: ${e.scrollWidth}x${e.scrollHeight} in ${e.clientWidth}x${e.clientHeight}`);
