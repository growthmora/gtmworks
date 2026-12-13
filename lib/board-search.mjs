// What a Kanban board's search reads of a Task (#2941, #2984; the Engine's own page: filterTask,
// plugins/kanban/dashboard/dist/index.js:820-826): the seven fields that page reads, its id, its title, its description,
// its result, its latest Run's summary, its assignee and its tenant. In gtmworks's words the assignee is the Agent, by the
// name the reader sees, and the tenant is the Business line, by its name and its slug (the Engine's own tenant); Whole
// Company has no tenant, as there. The live board (app/board-filters.tsx matchesSearch) and the archived list
// (lib/company-board-archive.mjs readArchivedCards) both read this one text, so a word found on a Task is still found once
// it is archived.

/** @typedef {{id:string,title:string,description?:string,result?:string,summary?:string,agent:{name:string}|null,line?:import('./business-lines-skill.mjs').CardLine|null}} SearchedTask */

/** The text a search looks in, the seven fields one after another. @param {SearchedTask} task @returns {string} */
export function searchedText(task) {
 const line=task.line?.kind==='line'?`${task.line.name} ${task.line.slug}`:task.line?.kind==='other'?task.line.name:'';
 return `${task.id} ${task.title} ${task.description??''} ${task.result??''} ${task.summary??''} ${task.agent?.name??''} ${line}`;
}
