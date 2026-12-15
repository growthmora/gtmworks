import { readFileSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';

// Each file under tests/ keeps its row beside it, in tests/rows/ (#229): the file's own row comes first, and a browser
// spec's rows from "The browser suite, case by case" follow under `## Cases`. A row lives with the test it names, so two
// pull requests that add different tests never edit one shared table, even when their new files sort next to each
// other. docs/testing.md points at `node scripts/testing-doc.mjs --print`, which prints both tables from those rows,
// sorted by path; `./ci.sh static` runs the check as a node test (tests/testing-doc.test.mjs) and names every file with
// no row, every row with no file, and every row file that keeps two rows for its own file.
//
// A row is written a line to each thing it says (#2522): git compares line by line, so a row kept as one long table line
// conflicts for certain between any two pull requests that extend the same test, while a line each lets two tickets add
// two different lines and merge. A line is `<cell><mark> <text>`: the cell is `file`, `promise`, `runtime`,
// `also guarded by` or `decision`, in that order, and the mark `:` begins the cell or continues it after a space, while
// `,` and `;` continue it after that mark (`decision, extended (#2159)` reads as ", extended (#2159)" after the line
// above). `node scripts/testing-doc.mjs --print` joins the lines back into the one table row each file's row always was.
//
// Two tickets that extend one test still add their lines at one place, the end of a cell and of the cases, and git
// conflicts there (#3278). A ticket's own lines may therefore go in a file of their own beside the row,
// `tests/rows/<test>.extensions/<n>.md`, n its ticket: its cell lines (`promise`, `also guarded by`, `decision`), its new
// case rows and `case "<title>": <text>` lines that add to a case's reason. The reader puts each extension's cell lines
// after their cell's own lines, its cases after the row file's, and its case text after the case's reason, by ticket
// number, so two branches add two files, merge in either order and print one row. An extension that names no row, is
// not its ticket's, repeats evidence already written, adds a case another entry has, or is no such line is a problem.

export const DOC = 'docs/testing.md';
export const ROWS = 'tests/rows';
const ROW_PREFIX = 'rows/';
const FILE_HEADER = '| File | Promise | Runtime | Also guarded by | Decision |';
const CASE_HEADER = '| Case | Decision | Why, and what guards it now |';
const FILE_RULE = '|---|---|---|---|---|';
const CASE_RULE = '|---|---|---|';
// Rows for a folder are data for a test, like the failed job logs and the files a test reads as its input (#1398): the
// folder keeps one row, not each file.
const folders = ['ci-logs/', 'fixtures/'];
/** The cells of a row, in the order they print: the line that begins a cell says which one by its first words. */
export const CELLS = ['file', 'promise', 'runtime', 'also guarded by', 'decision'];
const CELL_LINE = new RegExp(`^(${CELLS.join('|')})([:,;])(?: (.*))?$`);
const JOINERS = { ':': ' ', ',': ', ', ';': '; ' };
/** The folder beside a row file that holds its extensions, one file a ticket (#3278). */
export const EXTENSIONS = '.extensions';
const inExtensions = name => name.split(/[\\/]/).slice(0, -1).some(part => part.endsWith(EXTENSIONS));
const CASE_CHANGE = /^case ".+": .+$/;

const title = text => (text.length > 160 ? `${text.slice(0, 157)}...` : text);

/** Every file under tests/ as git sees it, untracked ones included, folded to one entry per data folder. */
export function testFiles(root = '.') {
  const listed = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '--', 'tests'], { cwd: root, encoding: 'utf8' })
    .split('\n').filter(Boolean).map(path => path.slice('tests/'.length));
  return [...new Set(listed
    .filter(path => !path.startsWith(ROW_PREFIX))
    .map(path => (/\.(test|spec)\.[^/]+$/.test(path) ? path : folders.find(folder => path.startsWith(folder)) ?? path)))]
    .sort();
}

/** The row file for a file under tests/: its path, and `index.md` for a folded folder. */
export const rowPath = path => `${ROWS}/${path.endsWith('/') ? `${path}index` : path}.md`;

/** The tests-relative path a row file declares, read from its own name. */
export function declaredPath(file) {
  const path = relative(ROWS, file).split('\\').join('/').replace(/\.md$/, '');
  return path.endsWith('/index') ? path.slice(0, -'index'.length) : path;
}

/** Every row file under tests/rows/ as a path from the repository root, in path order. */
export function rowFiles(root = '.') {
  return readdirSync(join(root, ROWS), { recursive: true })
    .filter(name => name.endsWith('.md') && !inExtensions(name) && statSync(join(root, ROWS, name)).isFile())
    .sort()
    .map(name => `${ROWS}/${name.split('\\').join('/')}`);
}

/** Whether a line is the file's own row written as one table line, the shape before #2522. */
export const isTableRow = (line, path) => line.startsWith(`| \`${path}\` |`);
/** Whether a line is one of a spec's case rows, under `## Cases`. */
const isCaseRow = (line, path) => line.startsWith(`| \`${path}\` "`);

/**
 * The rows a row file's lines write, in file order: each begins at a `file:` line and runs over the lines that follow it.
 * A row still written as one table line (before #2522) is read too, flagged `legacy`, so that a branch that has not yet
 * been converted prints as it did while `rowProblems` tells it to run scripts/testing-rows-lines.mjs. `lines` that
 * belong to no row, or come out of order, are returned apart: `stray` and `misplaced`.
 */
export function parseRows(lines, path) {
  const rows = [], stray = [], misplaced = [];
  let open = null, legacy = 0;
  const close = () => {
    if (open) rows.push('|' + open.cells.map(cell => ` ${cell.text} `).join('|') + '|');
    open = null;
  };
  for (const line of lines) {
    const found = CELL_LINE.exec(line);
    if (!found) {
      if (isTableRow(line, path)) {
        close();
        rows.push(line);
        legacy++;
      } else stray.push(line);
      continue;
    }
    const [, name, mark, text = ''] = found;
    const place = CELLS.indexOf(name);
    if (name === 'file') {
      close();
      if (mark !== ':') misplaced.push(line);
      open = { cells: [{ place, text }] };
    } else if (!open) stray.push(line);
    else {
      const last = open.cells.at(-1);
      if (place < last.place) misplaced.push(line);
      else if (place === last.place) last.text += JOINERS[mark] + text;
      else if (mark !== ':') misplaced.push(line);
      else open.cells.push({ place, text });
    }
  }
  close();
  return { rows, stray, misplaced, legacy };
}

/**
 * Every extension under tests/rows/ (#3278), grouped by the row file it extends: `ticket` is its number, null for a file
 * not named `<n>.md` directly in a `<test>.extensions/` folder, and the groups keep their files in ticket order.
 */
export function extensionFiles(root = '.') {
  const groups = new Map();
  const base = join(root, ROWS);
  for (const name of readdirSync(base, { recursive: true }).map(name => name.split('\\').join('/')).sort()) {
    if (!inExtensions(name) || !statSync(join(base, name)).isFile()) continue;
    const parts = name.split('/');
    const at = parts.findIndex(part => part.endsWith(EXTENSIONS));
    const rowFile = `${ROWS}/${parts.slice(0, at + 1).join('/').slice(0, -EXTENSIONS.length)}.md`;
    const own = at === parts.length - 2 && /^([1-9]\d*)\.md$/.exec(parts.at(-1));
    if (!groups.has(rowFile)) groups.set(rowFile, []);
    groups.get(rowFile).push({ file: `${ROWS}/${name}`, ticket: own ? Number(own[1]) : null, text: readFileSync(join(base, name), 'utf8') });
  }
  for (const list of groups.values()) list.sort((a, b) => (a.ticket ?? Infinity) - (b.ticket ?? Infinity) || (a.file < b.file ? -1 : 1));
  return groups;
}

const caseTitle = line => /^\| `[^`]+` "(.+)" \| /.exec(line)?.[1];
/** A case row's reason, the text of its last cell. */
const caseReason = line => /^\| `[^`]+` ".+" \| (?:stays|moved|removed) \| (.*?) *\|\s*$/.exec(line)?.[1] ?? '';
/** What a line says, its cell and its trimmed text, so a mark or spacing never lets the same evidence in twice. */
const evidence = line => {
  const cell = CELL_LINE.exec(line.trim());
  return cell ? `${cell[1]}\n${(cell[3] ?? '').trim()}` : line.trim();
};

/**
 * A row file's lines with its extensions read in (#3278): each extension's cell lines after the last line of their cell
 * (or of the cell before it), its case rows after the cases, and its `case "<title>":` text at the end of that case's
 * reason, in ticket order. `problems` names every extension line that was not read, and why; nothing is chosen silently.
 */
export function extendLines(lines, extensions, path) {
  const problems = [];
  const cellLines = lines.filter(line => !isCaseRow(line, path));
  const cases = lines.filter(line => isCaseRow(line, path));
  const seen = new Set(lines.map(evidence));
  const hasRow = cellLines.some(line => CELL_LINE.exec(line)?.[1] === 'file');
  const legacy = cellLines.some(line => isTableRow(line, path));
  const changes = [];
  for (const { file, ticket, text } of extensions) {
    if (ticket === null) {
      problems.push(`${file}: an extension is named after its ticket, tests/rows/<test>${EXTENSIONS}/<n>.md`);
      continue;
    }
    const own = text.split('\n').map(line => line.trimEnd()).filter(line => line !== '');
    if (own.length === 0) problems.push(`${file}: an extension with no line`);
    else if (!new RegExp(`#${ticket}(?!\\d)`).test(text)) problems.push(`${file}: names no #${ticket}, the ticket it is named after`);
    for (const line of own) {
      if (seen.has(evidence(line))) {
        problems.push(`${file}: evidence already written in the row or another extension: ${title(line)}`);
        continue;
      }
      seen.add(evidence(line));
      const cell = CELL_LINE.exec(line);
      if (isCaseRow(line, path)) {
        const name = caseTitle(line);
        if (name !== undefined && cases.some(other => caseTitle(other) === name)) problems.push(`${file}: a case another entry already has; add to its reason with case "${name}": <text>`);
        else cases.push(line);
      } else if (CASE_CHANGE.test(line)) changes.push({ file, line });
      else if (!cell) problems.push(`${file}: text that is neither a row line, a case row nor a case's added reason: ${title(line)}`);
      else if (cell[1] === 'file' || cell[1] === 'runtime') problems.push(`${file}: an extension adds to the promise, the other guards and the decision; the ${cell[1]} stays in the row: ${title(line)}`);
      else if (!hasRow || legacy) problems.push(`${file}: extends a row ${legacy ? 'written as one table line (node scripts/testing-rows-lines.mjs converts it)' : `that ${path} does not have`}: ${title(line)}`);
      else if (cell[2] !== ':' && !cellLines.some(other => CELL_LINE.exec(other)?.[1] === cell[1])) problems.push(`${file}: the row has no ${cell[1]} to continue; begin it with a colon: ${title(line)}`);
      else if (cellLines.includes(`${cell[1]}: —`)) problems.push(`${file}: the row's ${cell[1]} is —; write it in the row file in its place: ${title(line)}`);
      else {
        const place = CELLS.indexOf(cell[1]);
        const at = cellLines.findLastIndex(other => {
          const found = CELL_LINE.exec(other);
          return found && CELLS.indexOf(found[1]) <= place;
        });
        cellLines.splice(at + 1, 0, line);
      }
    }
  }
  // A case's title may hold `": ` itself, so the line is matched against the titles the cases have; a line two titles
  // fit is refused, never read into either.
  for (const { file, line } of changes) {
    const fits = cases.map(caseTitle).filter(name => name !== undefined && line.startsWith(`case "${name}": `));
    const name = fits[0];
    const at = cases.findIndex(other => caseTitle(other) === name);
    const more = name === undefined ? '' : line.slice(`case "${name}": `.length);
    if (fits.length > 1) problems.push(`${file}: adds to one of ${fits.length} cases whose titles it fits; write that case's reason in the row file: ${title(line)}`);
    else if (at < 0) problems.push(`${file}: adds to a case ${path} has no row for: ${title(line)}`);
    else if (caseReason(cases[at]).includes(more)) problems.push(`${file}: evidence already written in the case's reason: ${title(line)}`);
    else cases[at] = `${cases[at].replace(/ \|\s*$/, '')} ${more} |`;
  }
  return { lines: [...cellLines, ...cases], problems };
}

/**
 * Reads every row file under tests/rows/, in path order, each with its extensions (#3278). `row` is the file's own row and
 * `moreRows` the other rows that name it, so a row file keeping its row twice is named rather than silently read as its
 * first. An extension folder beside no row file is an entry of its own, `orphan`, named in `extensionProblems`.
 * `extensions: false` reads the row files alone, as the conversion to lines compares them.
 */
export function readRows(root = '.', { extensions: read = true } = {}) {
  const extensions = read ? extensionFiles(root) : new Map();
  const files = rowFiles(root);
  const entries = files.map(file => {
    const path = declaredPath(file);
    const written = readFileSync(join(root, file), 'utf8').split('\n').filter(line => line.trim() !== '' && line.trim() !== '## Cases');
    const extended = extendLines(written, extensions.get(file) ?? [], path);
    const lines = extended.lines;
    // A spec whose last case moved or was removed is gone from the tree, but its case rows keep their decision here:
    // such a row file has no file row, only case rows.
    const cases = lines.filter(line => isCaseRow(line, path));
    const parsed = parseRows(lines.filter(line => !cases.includes(line)), path);
    const own = parsed.rows.filter(line => isTableRow(line, path));
    return {
      path, file, row: own[0] ?? '', moreRows: own.slice(1), cases, legacy: parsed.legacy, misplaced: parsed.misplaced,
      other: [...parsed.stray, ...parsed.rows.filter(line => !own.includes(line))], extensionProblems: extended.problems,
    };
  });
  const orphans = [...extensions].filter(([file]) => !files.includes(file)).map(([file, list]) => ({
    path: declaredPath(file), file, row: '', moreRows: [], cases: [], legacy: 0, misplaced: [], other: [], orphan: true,
    extensionProblems: list.map(extension => `${extension.file}: extends ${file}, which does not exist`),
  }));
  return [...entries, ...orphans];
}

/**
 * A row as the lines that write it, one for each thing it says (#2522): the promise a sentence to a line, the other
 * guards and the decision an entry to a line. Joined back by `parseRows`, they are the same row to the byte. Throws for a
 * row that would not come back as it was, which is then written by hand.
 */
export function rowLines(row) {
  const cells = row.slice(1, -1).split(/(?<!\\)\|/);
  if (!row.startsWith('|') || !row.endsWith('|') || row.length < 2 || cells.length > CELLS.length) throw new Error(`not a row of at most ${CELLS.length} cells: ${title(row)}`);
  const lines = cells.flatMap((raw, place) => {
    const text = raw.slice(1, -1);
    if (raw.length < 2 || !raw.startsWith(' ') || !raw.endsWith(' ') || text !== text.trim()) throw new Error(`cell ${place + 1} is not its text between single spaces: ${title(row)}`);
    const name = CELLS[place];
    // The promise breaks after each sentence and after each ticket's own clause, the one that ends in its "(#n)"; the guards
    // and the decision break at each entry. A comma inside a parenthesis never breaks a line.
    const entries = [];
    if (name === 'promise' || name === 'also guarded by' || name === 'decision') {
      let depth = 0, from = 0, mark = ':';
      const breaks = (at, sentence) => {
        if (sentence) return /[.!?)]/.test(text[at - 1]) && text[at] === ' ' && /[A-Z#`"(]/.test(text[at + 1] ?? '');
        const after = name !== 'promise' || text[at - 1] === ')';
        return depth === 0 && after && (text[at] === ',' || text[at] === ';') && text[at + 1] === ' ' && text[at + 2] && text[at + 2] !== ' ';
      };
      for (let at = 0; at < text.length; at++) {
        if (text[at] === '(') depth++;
        else if (text[at] === ')') depth = Math.max(0, depth - 1);
        if (name === 'promise' && depth === 0 && breaks(at, true)) {
          entries.push([mark, text.slice(from, at)]);
          mark = ':';
          from = at + 1;
        } else if (breaks(at, false)) {
          entries.push([mark, text.slice(from, at)]);
          mark = text[at];
          from = at + 2;
        }
      }
      entries.push([mark, text.slice(from)]);
    } else entries.push([':', text]);
    return entries.map(([mark, part]) => `${name}${mark}${part === '' ? '' : ` ${part}`}`);
  });
  const back = parseRows(lines, '').rows;
  if (back.length !== 1 || back[0] !== row) throw new Error(`the lines do not read back as the row: ${title(row)}`);
  return lines;
}

/**
 * Names every file with no row, every row with no file, every file with more than one row and every row file keeping
 * two rows for its own file (#229), on fixtures or on the real tree. `files` are tests-relative paths; `rows` carry
 * `path`, `file`, `row`, `moreRows` and `cases`.
 */
export function rowProblems(files, rows) {
  const problems = [];
  const seen = new Map();
  for (const row of rows) {
    if (row.row && !files.includes(row.path)) problems.push(`${row.file}: names no file (tests/${row.path} does not exist)`);
    if (!row.row && row.cases.length === 0 && !row.orphan) problems.push(`${row.file}: has no row`);
    if (row.moreRows?.length) problems.push(`${row.file}: has ${row.moreRows.length + 1} rows for tests/${row.path}`);
    if (row.legacy) problems.push(`${row.file}: the row is one table line; write a line to each thing it says (node scripts/testing-rows-lines.mjs does it)`);
    for (const line of row.misplaced ?? []) problems.push(`${row.file}: a line out of its place (the cells come in the order ${CELLS.join(', ')}; only a line beginning a cell may use a colon): ${title(line)}`);
    if (seen.has(row.path)) problems.push(`tests/${row.path}: more than one row (${seen.get(row.path).file} and ${row.file})`);
    else seen.set(row.path, row);
    for (const line of row.cases) {
      if (!row.path.endsWith('.spec.ts')) problems.push(`${row.file}: a case row names tests/${row.path}, which is not a browser spec`);
      if (!/^\| `[^`]+` ".+" \| (stays|moved|removed) \|/.test(line)) problems.push(`${row.file}: a case row does not name a decision: ${title(line)}`);
    }
    for (const line of row.other) problems.push(`${row.file}: text that is neither the file's row nor a case row: ${title(line)}`);
    problems.push(...(row.extensionProblems ?? []));
  }
  for (const path of files) {
    if (!seen.get(path)?.row) problems.push(`tests/${path}: no row (write ${rowPath(path)})`);
  }
  return problems;
}

/** A case row's parts: the spec it names, the case's title as Playwright lists it, the decision and its reason. */
export function caseRow(line) {
  const match = /^\| `([\w/-]+\.spec\.ts)` "(.+)" \| (stays|moved|removed) \| (.*) \|$/.exec(line);
  return match ? { file: match[1], title: match[2].replaceAll('\\|', '|'), decision: match[3], why: match[4] } : null;
}

/** Every case row in `rows` (see readRows), as `caseRow` reads it. */
export function caseDecisions(rows) {
  return rows.flatMap(row => row.cases).map(caseRow).filter(Boolean);
}

/** Both tables, printed from the rows. File rows are sorted by path; a spec's cases keep their order. */
export function renderTables(rows) {
  // A plain code-unit sort, so every Node makes the same order: ICU's collation may differ between versions.
  const sorted = [...rows].sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const fileRows = sorted.map(row => row.row).filter(Boolean);
  const caseRows = sorted.flatMap(row => row.cases);
  return [[FILE_HEADER, FILE_RULE, ...fileRows], [CASE_HEADER, CASE_RULE, ...caseRows]].map(lines => lines.join('\n')).join('\n\n') + '\n';
}

/** Everything an unpaired row or a file without its row would be told, in one list; the check `./ci.sh static` runs. */
export function problems(root = '.') {
  return rowProblems(testFiles(root), readRows(root));
}

function main(argv) {
  const root = process.cwd();
  if (argv.includes('--print')) {
    process.stdout.write(renderTables(readRows(root)));
    return;
  }
  const found = problems(root);
  if (found.length) {
    for (const problem of found) console.error(problem);
    process.exitCode = 1;
    return;
  }
  console.log(`${ROWS}/: every file under tests/ has its row`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main(process.argv.slice(2));
