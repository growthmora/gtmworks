/** The modal window over the page, the last on it when one is over another, or null. A window that is open but not modal (a
 * Task beside its board, #3821) lies under it and leaves the page in reach, so it is never the one. */
export const topModal = () => [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].at(-1) ?? null;
