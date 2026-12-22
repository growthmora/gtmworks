/** The comment that opens the Suspense boundary the server drew in `box`, which React's reveal script marks ("$~": its
 * content has arrived and waits to be revealed; "$": revealed). */
export const boundaryOf = (box: Element) => {
 const walker = document.createTreeWalker(box, NodeFilter.SHOW_COMMENT);
 for (let node = walker.nextNode(); node; node = walker.nextNode()) if ((node as Comment).data.startsWith('$')) return node as Comment & { _reactRetry?: () => void };
 return null;
};
