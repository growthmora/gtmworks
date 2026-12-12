// A webpack loader (next.config.mjs) that gives the React Next 15 bundles for the browser the fix React itself shipped in
// react-dom 19.3 (#2813). While a page hydrates, an element whose children are still streaming in (a part Flight sent
// later, past its row size, as a page as long as the Activity log is) suspends; React replays that element once the part
// lands, but this React replays it from inside itself, takes the element's first child for the element, and reports the
// page's own HTML as a mismatch (React #418), drawing the whole page again in the browser. The fix starts the replayed
// element from its own place again. A React that already has it is left as it is; one with neither text stops the build,
// so an update of Next is looked at, and this loader goes once Next bundles a React with the fix (#2886).
const broken = /(case 5:\n(\s*)resetHooksOnUnwind\((next|unitOfWork)\);\n)(\s*default:)/;
const fixed = /case 5:\n\s*resetHooksOnUnwind\((next|unitOfWork)\);\n\s*var fiber = \1;\n\s*fiber === hydrationParentFiber &&/;

export default function reactReplayFix(source) {
 if (fixed.test(source)) return source;
 const found = source.match(new RegExp(broken.source, 'g')) ?? [];
 if (found.length !== 1) throw new Error(`${this.resourcePath}: the React hydration replay fix (#2813, scripts/react-replay-fix-loader.mjs) found ${found.length} places to fix, not 1: look at the React this Next bundles`);
 return source.replace(broken, (_, head, indent, fiber, tail) => {
  const more = `${indent}  `;
  return `${head}${indent}var fiber = ${fiber};
${indent}fiber === hydrationParentFiber &&
${more}(isHydrating
${more}  ? (popToNextHostParent(fiber),
${more}    5 === fiber.tag &&
${more}      null != fiber.stateNode &&
${more}      (nextHydratableInstance = fiber.stateNode))
${more}  : (popToNextHostParent(fiber), (isHydrating = !0)));
${tail}`;
 });
}
