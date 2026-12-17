/** The pair proof's route back after a candidate's failure (#3651), in the order its state asks for.
 * A frozen candidate (paused) answers nothing, so it is killed first: a request it holds fails at once instead of
 * waiting the whole route back, and a read naming no build goes on to A: the candidate is a page process, which has
 * sent nothing of a page it had not finished (lib/whole-answer.mjs, #3687). A candidate still running (mismatched,
 * unready) is first told to stop (`drain`, SIGTERM): gtmworks's web server then takes no new request, so a page asked
 * of it goes on to A and a write its own era's tab sends after the failure is never stored, and it finishes the pages
 * it began, its own build's (lib/graceful-close.mjs). The gateway is then routed away from it, and the stop waited for.
 * One already gone is only routed away from.
 * @template T
 * @param {{state:()=>Promise<{Running?:boolean,Paused?:boolean}|null>,route:()=>Promise<T>,kill:()=>Promise<unknown>,drain:()=>Promise<unknown>,stop:()=>Promise<unknown>}} steps
 * @returns {Promise<T>} */
export async function routeBack({state,route,kill,drain,stop}) {
 const before=await state();
 if(before?.Paused) {
  await kill();
  return route();
 }
 if(before?.Running) await drain();
 const routing=await route();
 if(before?.Running&&(await state())?.Running) await stop();
 return routing;
}
