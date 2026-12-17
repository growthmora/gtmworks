/** The pair proof's route back after a candidate's failure (#3651), in the order its state asks for.
 * A frozen candidate (paused) answers nothing, so it is killed first: a request it holds fails at once instead of
 * waiting the whole route back, and a read naming no build goes on to A. A candidate still running (mismatched,
 * unready) may be answering a page, so the gateway is routed away from it first and it is stopped only then: the page
 * ends whole on the old routing's worker, and the stop lets its server finish what it began. One already gone is only
 * routed away from.
 * @template T
 * @param {{state:()=>Promise<{Running?:boolean,Paused?:boolean}|null>,route:()=>Promise<T>,kill:()=>Promise<unknown>,stop:()=>Promise<unknown>}} steps
 * @returns {Promise<T>} */
export async function routeBack({state,route,kill,stop}) {
 if((await state())?.Paused) {
  await kill();
  return route();
 }
 const routing=await route();
 if((await state())?.Running) await stop();
 return routing;
}
