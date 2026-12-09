// The lines of a Skill's text and their comparison (#181, #2037). The pinned Engine has no management route over its
// Skill ledger (engine.md), so the page draws one column of the text it has; this comparison is kept because a route that
// returns the text before a change would make the reference's two-column page possible. The reference's heuristic
// (design-reference/app.js 7276-7280): the same line is untagged, a line only in one text is New or Removed, and a line
// only there whose first two words match one only in the other text is Edited in both.
const clean = line => line.replace(/[ \t]+$/, '');
const head = line => line.trim().split(/\s+/).slice(0, 2).join(' ');
// The front matter's description, as a plain line: YAML quotes are not part of it.
const unquote = value => value.replace(/^(['"])(.*)\1$/, '$2').trim();
// A body line as a step a person reads: no heading or list mark, no emphasis, no backticks, and no rule standing in it.
const step = line => line.trim()
 .replace(/^#{1,6}(?:\s+|$)/, '')
 .replace(/^(?:[-*+]|\d+[.)])\s+/, '')
 .replace(/[*`]/g, '')
 .trim();

/** @param {unknown} text @returns {{description:string|null, steps:string[]}} */
export function skillContent(text) {
 if (typeof text !== 'string') return { description: null, steps: [] };
 const lines = text.replace(/\r\n?/g, '\n').split('\n').map(clean);
 let description = null;
 let body = lines;
 // Only an opening `---` line, closed by the next one, is front matter; a `---` later in the body is a divider.
 if (lines[0]?.trim() === '---') {
  const end = lines.findIndex((line, index) => index > 0 && line.trim() === '---');
  if (end > 0) {
   const named = lines.slice(1, end).find(line => /^description\s*:/.test(line));
   if (named) description = unquote(named.replace(/^description\s*:\s*/, '')) || null;
   body = lines.slice(end + 1);
  }
 }
 const steps = body.map(step).filter(line => line !== '' && !/^(?:-{3,}|_{3,})$/.test(line));
 return { description, steps };
}

/** @param {unknown} text @returns {string[]} */
export function skillLines(text) {
 return skillContent(text).steps;
}

/** @param {string[]} lines @param {string[]} other @param {'new'|'removed'} alone @returns {{text:string,tag:'new'|'edited'|'removed'|null}[]} */
function tagLines(lines, other, alone) {
 const here = new Set(lines);
 const there = new Set(other);
 const onlyOther = other.filter(line => !here.has(line));
 return lines.map(text => {
  if (there.has(text)) return { text, tag: null };
  return { text, tag: onlyOther.some(line => head(line) === head(text)) ? 'edited' : alone };
 });
}

/** @param {unknown} before @param {unknown} after */
export function compareSkillText(before, after) {
 const oldLines = skillLines(before);
 const newLines = skillLines(after);
 return { before: tagLines(oldLines, newLines, 'removed'), after: tagLines(newLines, oldLines, 'new') };
}
