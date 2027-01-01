// Whether a link press opens its page here, in this tab (#1513): a plain left press on an anchor that asks for neither
// another window nor a download. Whether the press was already handled is not part of it: that says who acted on it,
// not where it opens.
type Press = Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>;
type Anchor = Pick<HTMLAnchorElement, 'target' | 'hasAttribute'>;

/** Whether `event` opens `anchor` here, in this tab; with no anchor, only the press is judged. */
export function opensHere(event: Press, anchor?: Anchor | null): boolean {
 if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return false;
 return !anchor || (!anchor.target || anchor.target === '_self') && !anchor.hasAttribute('download');
}

/** The link a click opens here, in this tab, if it is one's. */
export function linkOpenedHere(event: MouseEvent): HTMLAnchorElement | null {
 const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
 return link instanceof HTMLAnchorElement && opensHere(event, link) ? link : null;
}
