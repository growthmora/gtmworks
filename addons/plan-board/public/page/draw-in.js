// A phone's keyboard writes a word as one composition: it grows letter by letter in the field that holds it, and is lost, or
// written again from its first letter, when the page draws another field in that one's place. So the field a person is
// typing in is never drawn anew under them.

/** A search box narrows what is under it as it is typed in: everything around it is drawn again, and it stays. */
const isSearch = field => field?.matches?.('input[type="search"]');
/** Where a node's field is in the new nodes: by its id, its `data-focus`, or as their only search box. */
const twinOf = (field, nodes) => {
  const named = field.id ? `#${CSS.escape(field.id)}` : field.dataset.focus ? `[data-focus="${CSS.escape(field.dataset.focus)}"]` : 'input[type="search"]';
  for (const node of nodes) { const twin = node.matches?.(named) ? node : node.querySelector?.(named); if (twin) return twin; }
  return null;
};
const pathTo = (node, box) => { const path = []; for (let at = node; at && at !== box; at = at.parentNode) path.push(at); return path; };

/**
 * Puts `nodes` in `box` in place of what it held, as `replaceChildren` does, but keeps the search box being typed in, with
 * the elements around it, when the new nodes have it in the same place. Answers the first element now in the box.
 * @param {Element} box @param {...(Node|null)} nodes
 */
export function drawIn(box, ...nodes) {
  const shown = nodes.filter(Boolean), field = document.activeElement;
  const twin = isSearch(field) && box.contains(field) ? twinOf(field, shown) : null;
  const was = twin ? pathTo(field, box) : [], now = twin ? pathTo(twin, null) : [];
  if (!twin || was.length !== now.length || was.some((node, at) => node.tagName !== now[at].tagName)) { box.replaceChildren(...shown); return box.firstElementChild; }
  // From the box down to the field: what stood beside each kept element goes, and what the new one stands among comes.
  let into = box, among = shown;
  for (let at = was.length - 1; at >= 0; at -= 1) {
    const kept = was[at], fresh = now[at], place = among.indexOf(fresh);
    for (const other of [...into.childNodes]) if (other !== kept) other.remove();
    const beside = [...among];
    kept.before(...beside.slice(0, place)); kept.after(...beside.slice(place + 1));
    if (kept !== field) for (const name of new Set([...kept.getAttributeNames(), ...fresh.getAttributeNames()])) {
      const said = fresh.getAttribute(name);
      if (said === null) kept.removeAttribute(name); else if (kept.getAttribute(name) !== said) kept.setAttribute(name, said);
    }
    into = kept; among = [...fresh.childNodes];
  }
  return box.firstElementChild;
}

/**
 * Where a field being typed in stands on the screen, before what is around it is drawn again. Answers how to scroll
 * `boxes`, outermost last, so that it stands there still, whatever came above it (#5482); a field the person scrolled out
 * of `sight`, or none, moves nothing.
 * @param {Element|null} field @param {Element|null|undefined} sight @returns {(boxes:Array<Element|null>)=>void}
 */
export function standing(field, sight) {
  const stood = field?.matches('textarea') ? field.getBoundingClientRect() : null, seen = sight?.getBoundingClientRect();
  if (!stood || !seen || stood.bottom <= Math.max(0, seen.top) || stood.top >= Math.min(innerHeight, seen.bottom)) return () => {};
  return boxes => { if (field.isConnected) for (const box of boxes) if (box?.contains(field)) box.scrollTop += field.getBoundingClientRect().top - stood.top; };
}
