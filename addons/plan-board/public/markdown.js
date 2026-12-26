// A Plan card's description and its comments, as the page reads them (#1373, #1376, spec #1365 stories 42 and 50). The description is kept as the Markdown a
// person typed, byte for byte; this reads it into blocks and inline pieces the page draws as elements, so nothing in it
// is ever read as HTML. It reads what the description editor writes: headings, bulleted and numbered lists (nested by
// indent), quotes, code blocks, dividers, tables, bold, italic, struck-through and code text, links, images the card holds
// (`files/<id>`, under the Add-on's own address), and mentions of the board's people
// (`[@Name](mention:<person id>)`), of an Agent (`[@Name](agent:<Agent id>)`, #1384) and of a Plan card or a board
// (`[@card](card:<card id>)`, `[@board](board:<board id>)`, #2455: the Add-on keeps no title in the text). A link to anything but the web or mail, and an image that is not one of the card's
// own files, are kept as the text they were. Beside it, the emoji the editor offers by name, and a comment box's mentions
// (`mentions`). A plain script, read by the page and by the Add-on's node tests alike.
(() => {
  const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
  const fileAddress = new RegExp(`^files/${uuid}$`, 'i');
  const mentionAddress = new RegExp(`^mention:(${uuid})$`, 'i');
  const agentAddress = new RegExp(`^agent:(${uuid})$`, 'i');
  const linkAddress = new RegExp(`^(card|board):(${uuid})$`, 'i');
  const webAddress = /^https?:\/\/[^\s<>"]+$/i;
  const mailAddress = /^mailto:[^\s<>"]+$/i;
  const punctuation = /[!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~]/;
  const wordy = /[\p{L}\p{N}]/u;

  /** @param {any[]} inline pieces with neighbouring text joined */
  const joined = inline => inline.reduce((all, piece) => {
    const last = all[all.length - 1];
    if (piece.kind === 'text' && last?.kind === 'text') last.text += piece.text;
    else if (piece.kind !== 'text' || piece.text) all.push(piece.kind === 'text' ? { ...piece } : piece);
    return all;
  }, []);

  /** Where the `)` that closes the address starting at `from` is, its brackets balanced, or -1. */
  function addressEnd(source, from) {
    let depth = 0;
    for (let at = from; at < source.length; at++) {
      const mark = source[at];
      if (mark === '\\') { at++; continue; }
      if (mark === '\n' || mark === ' ') return -1;
      if (mark === '(') depth++;
      else if (mark === ')') { if (depth === 0) return at; depth--; }
    }
    return -1;
  }
  /** Where the `]` that closes the label starting at `from` is, its brackets balanced, or -1. */
  function labelEnd(source, from) {
    let depth = 0;
    for (let at = from; at < source.length; at++) {
      const mark = source[at];
      if (mark === '\\') { at++; continue; }
      if (mark === '[') depth++;
      else if (mark === ']') { if (depth === 0) return at; depth--; }
    }
    return -1;
  }
  /** The closing run of `marks` for one opened at `from`: not right after a space, and for `_` not inside a word. */
  function closing(source, from, marks) {
    for (let at = source.indexOf(marks, from + 1); at !== -1; at = source.indexOf(marks, at + 1)) {
      if (at === from) continue;
      if (source[at - 1] === '\\') continue;
      if (/\s/.test(source[at - 1])) continue;
      // A single mark is not the half of a double one.
      if (marks.length === 1 && (source[at + 1] === marks || source[at - 1] === marks)) continue;
      if (marks[0] === '_' && wordy.test(source[at + marks.length] ?? '')) continue;
      return at;
    }
    return -1;
  }

  /** A run of inline Markdown, its line ends as breaks. @param {string} source */
  function inline(source) {
    const pieces = [];
    let at = 0;
    const text = value => pieces.push({ kind: 'text', text: value });
    while (at < source.length) {
      const mark = source[at];
      const rest = source.slice(at);
      if (mark === '\\' && punctuation.test(source[at + 1] ?? '')) { text(source[at + 1]); at += 2; continue; }
      if (mark === '\n') { pieces.push({ kind: 'break' }); at++; continue; }
      if (mark === '`') {
        const run = /^`+/.exec(rest)[0];
        const end = source.indexOf(run, at + run.length);
        if (end !== -1) { pieces.push({ kind: 'code', text: source.slice(at + run.length, end).replace(/\n/g, ' ') }); at = end + run.length; continue; }
        text(run); at += run.length; continue;
      }
      // An image: ![what it shows](address).
      if (mark === '!' && source[at + 1] === '[') {
        const close = labelEnd(source, at + 2);
        const end = close !== -1 && source[close + 1] === '(' ? addressEnd(source, close + 2) : -1;
        if (end !== -1) {
          const src = source.slice(close + 2, end), alt = source.slice(at + 2, close);
          // Only the card's own files: an image from elsewhere would tell its host who reads the board, and when.
          if (fileAddress.test(src)) { pieces.push({ kind: 'image', src, alt }); at = end + 1; continue; }
          text(source.slice(at, end + 1)); at = end + 1; continue;
        }
      }
      // A link, or a mention of one of the board's people: [label](address).
      if (mark === '[') {
        const close = labelEnd(source, at + 1);
        const end = close !== -1 && source[close + 1] === '(' ? addressEnd(source, close + 2) : -1;
        if (end !== -1) {
          const href = source.slice(close + 2, end), label = source.slice(at + 1, close);
          const person = mentionAddress.exec(href);
          if (person && label.startsWith('@') && label.length > 1) { pieces.push({ kind: 'mention', person: person[1].toLowerCase(), name: label.slice(1) }); at = end + 1; continue; }
          const agent = agentAddress.exec(href);
          if (agent && label.startsWith('@') && label.length > 1) { pieces.push({ kind: 'agent', agent: agent[1].toLowerCase(), name: label.slice(1) }); at = end + 1; continue; }
          const linked = linkAddress.exec(href);
          if (linked && label.startsWith('@') && label.length > 1) { const kind = linked[1].toLowerCase(); pieces.push({ kind, [kind]: linked[2].toLowerCase() }); at = end + 1; continue; }
          if (webAddress.test(href) || mailAddress.test(href)) { pieces.push({ kind: 'link', href, inline: inline(label) }); at = end + 1; continue; }
          text(source.slice(at, end + 1)); at = end + 1; continue;
        }
      }
      if (mark === '<') {
        const auto = /^<(https?:\/\/[^\s<>"]+)>/i.exec(rest);
        if (auto) { pieces.push({ kind: 'link', href: auto[1], inline: [{ kind: 'text', text: auto[1] }] }); at += auto[0].length; continue; }
      }
      // An address written out is a link, without the punctuation that ends its sentence.
      if ((mark === 'h' || mark === 'H') && !wordy.test(source[at - 1] ?? '')) {
        const bare = /^https?:\/\/[^\s<>"]+/i.exec(rest);
        if (bare) {
          let href = bare[0].replace(/[.,;:!?'"]+$/, '');
          while (href.endsWith(')') && (href.match(/\(/g)?.length ?? 0) < (href.match(/\)/g)?.length ?? 0)) href = href.slice(0, -1);
          pieces.push({ kind: 'link', href, inline: [{ kind: 'text', text: href }] }); at += href.length; continue;
        }
      }
      // Bold, italic and struck-through text, opened before something that is not a space.
      const marks = rest.startsWith('**') ? '**' : rest.startsWith('__') ? '__' : rest.startsWith('~~') ? '~~' : mark === '*' || mark === '_' ? mark : null;
      if (marks && source[at + marks.length] && !/\s/.test(source[at + marks.length]) && !(marks[0] === '_' && wordy.test(source[at - 1] ?? ''))) {
        const end = closing(source, at + marks.length - 1, marks);
        if (end !== -1) {
          const kind = marks === '~~' ? 'del' : marks.length === 2 ? 'strong' : 'em';
          pieces.push({ kind, inline: inline(source.slice(at + marks.length, end)) });
          at = end + marks.length;
          continue;
        }
      }
      text(mark); at++;
    }
    return joined(pieces);
  }

  const fence = /^ {0,3}(`{3,}|~{3,})\s*([^`\s]*)\s*$/;
  const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?(?:[ \t]+#+)?[ \t]*$/;
  const rule = /^ {0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/;
  const quote = /^ {0,3}> ?/;
  const item = /^( *)([-*+]|(\d{1,9})[.)])(?:[ \t]+(.*))?$/;
  const blank = line => !line.trim();
  /** A table's row: a line between bars. */
  const row = /^\s*\|.*\|\s*$/;
  /** A row's cells. A bar kept in a cell is written `\|`. */
  const cells = line => line.trim().replace(/^\|/, '').replace(/(?<!\\)\|$/, '').split(/(?<!\\)\|/).map(cell => cell.trim().replace(/\\\|/g, '|'));
  /** Whether a table starts at a line: a row, and under it a row of dashes. */
  const tabled = (lines, at) => row.test(lines[at]) && at + 1 < lines.length && lines[at + 1].includes('|') && cells(lines[at + 1]).every(cell => /^:?-+:?$/.test(cell));
  /** Whether the line at `at` starts a block of its own, ending a paragraph above it. */
  const starts = (lines, at) => [fence, heading, rule, quote, item].some(mark => mark.test(lines[at])) || tabled(lines, at);

  /** The blocks of some lines of Markdown. @param {string[]} lines */
  function blocks(lines) {
    const read = [];
    let at = 0;
    while (at < lines.length) {
      const line = lines[at];
      if (blank(line)) { at++; continue; }
      const fenced = fence.exec(line);
      if (fenced) {
        const body = [];
        at++;
        const closes = new RegExp(`^ {0,3}${fenced[1][0] === '`' ? '`' : '~'}{${fenced[1].length},}[ \\t]*$`);
        while (at < lines.length && !closes.test(lines[at])) body.push(lines[at++]);
        at++;
        read.push({ kind: 'code', language: fenced[2], text: body.join('\n') });
        continue;
      }
      const titled = heading.exec(line);
      if (titled) { read.push({ kind: 'heading', level: titled[1].length, inline: inline(titled[2] ?? '') }); at++; continue; }
      if (rule.test(line)) { read.push({ kind: 'rule' }); at++; continue; }
      if (quote.test(line)) {
        const said = [];
        while (at < lines.length && quote.test(lines[at])) said.push(lines[at++].replace(quote, ''));
        read.push({ kind: 'quote', blocks: blocks(said) });
        continue;
      }
      if (tabled(lines, at)) {
        const rows = [cells(line)];
        at += 2;
        while (at < lines.length && row.test(lines[at])) rows.push(cells(lines[at++]));
        // As wide as its widest row, so no cell's words are left out.
        const width = Math.max(...rows.map(one => one.length));
        const [head, ...body] = rows.map(one => Array.from({ length: width }, (_, n) => inline(one[n] ?? '')));
        read.push({ kind: 'table', head, rows: body });
        continue;
      }
      const first = item.exec(line);
      if (first) {
        const ordered = first[3] !== undefined, indent = first[1].length;
        const list = { kind: 'list', ordered, start: ordered ? Number(first[3]) : 1, items: [] };
        while (at < lines.length) {
          const next = item.exec(lines[at]);
          if (!next || next[1].length !== indent || (next[3] !== undefined) !== ordered) break;
          // An item's own lines: its first, then every line indented past its marker, or a line that goes on its text.
          const own = [next[4] ?? ''];
          const inside = indent + 2;
          at++;
          while (at < lines.length) {
            const following = lines[at];
            if (blank(following)) {
              if (at + 1 < lines.length && /^ */.exec(lines[at + 1])[0].length >= inside && !blank(lines[at + 1])) { own.push(''); at++; continue; }
              break;
            }
            const deeper = /^ */.exec(following)[0].length >= inside;
            if (deeper) { own.push(following.slice(Math.min(/^ */.exec(following)[0].length, indent + next[2].length + 1))); at++; continue; }
            if (starts(lines, at)) break;
            own.push(following); at++;
          }
          list.items.push(blocks(own));
          // A blank line between two items of the list keeps it going.
          if (at < lines.length && blank(lines[at]) && at + 1 < lines.length) {
            const after = item.exec(lines[at + 1]);
            if (after && after[1].length === indent && (after[3] !== undefined) === ordered) at++;
          }
        }
        read.push(list);
        continue;
      }
      const said = [line];
      at++;
      while (at < lines.length && !blank(lines[at]) && !starts(lines, at)) said.push(lines[at++]);
      read.push({ kind: 'paragraph', inline: inline(said.map(one => one.trim()).join('\n')) });
    }
    return read;
  }

  /** A description's blocks. @param {string} markdown */
  const read = markdown => blocks(String(markdown).replace(/\r\n?/g, '\n').split('\n'));
  /** The text of a block or an inline piece, with all it holds. @returns {string} */
  const said = part => part.text ?? [part.inline ?? part.blocks ?? part.items ?? [part.head ?? [], ...part.rows ?? []]].flat(3).map(said).join(' ');
  /**
   * The direction of a list, a quote or a table: its first letter's. The page says it, for `dir="auto"` passes over every
   * paragraph inside that has a `dir` of its own, and so read each Arabic list as left to right, its marks across from its words.
   */
  const direction = part => /^[\p{Script=Arabic}\p{Script=Hebrew}]$/u.test(said(part).match(/\p{L}/u)?.[0] ?? '') ? 'rtl' : 'ltr';
  /**
   * The emoji the description editor offers, by the short name typed after `:` (`:tada`); the description keeps the
   * character itself.
   */
  const emoji = Object.freeze(Object.entries({
    smile: '😄', grin: '😁', joy: '😂', laughing: '😆', blush: '😊', wink: '😉', heart_eyes: '😍', star_struck: '🤩', thinking: '🤔',
    neutral: '😐', unamused: '😒', sweat_smile: '😅', cry: '😢', sob: '😭', angry: '😠', scream: '😱', sleeping: '😴', sunglasses: '😎',
    nerd: '🤓', partying: '🥳', relieved: '😌', shrug: '🤷', facepalm: '🤦', pray: '🙏', clap: '👏', wave: '👋', ok_hand: '👌',
    thumbsup: '👍', thumbsdown: '👎', muscle: '💪', raised_hands: '🙌', point_right: '👉', point_left: '👈', eyes: '👀', brain: '🧠',
    heart: '❤️', orange_heart: '🧡', yellow_heart: '💛', green_heart: '💚', blue_heart: '💙', purple_heart: '💜', broken_heart: '💔',
    fire: '🔥', sparkles: '✨', star: '⭐', boom: '💥', tada: '🎉', confetti: '🎊', balloon: '🎈', gift: '🎁', trophy: '🏆', medal: '🏅',
    rocket: '🚀', zap: '⚡', bulb: '💡', check: '✅', white_check_mark: '✅', x: '❌', warning: '⚠️', question: '❓', exclamation: '❗',
    no_entry: '⛔', stop: '🛑', hourglass: '⏳', alarm: '⏰', calendar: '📅', clock: '🕒', pushpin: '📌', paperclip: '📎', link: '🔗',
    lock: '🔒', key: '🔑', memo: '📝', pencil: '✏️', book: '📖', books: '📚', clipboard: '📋', chart: '📈', chart_down: '📉', bar_chart: '📊',
    inbox: '📥', outbox: '📤', email: '📧', phone: '📱', computer: '💻', camera: '📷', video: '🎥', movie: '🎬', microphone: '🎤',
    headphones: '🎧', art: '🎨', mag: '🔍', megaphone: '📣', loudspeaker: '📢', bell: '🔔', speech: '💬', thought: '💭', moneybag: '💰',
    dollar: '💵', chart_up: '💹', briefcase: '💼', package: '📦', truck: '🚚', globe: '🌍', house: '🏠', office: '🏢', sun: '☀️',
    moon: '🌙', cloud: '☁️', rain: '🌧️', snowflake: '❄️', rainbow: '🌈', coffee: '☕', tea: '🍵', pizza: '🍕', cake: '🎂', apple: '🍎',
    seedling: '🌱', tree: '🌳', rose: '🌹', sunflower: '🌻', dog: '🐶', cat: '🐱', unicorn: '🦄', robot: '🤖', ghost: '👻', 100: '💯',
    plus: '➕', minus: '➖', arrow_right: '➡️', arrow_left: '⬅️', arrow_up: '⬆️', arrow_down: '⬇️', repeat: '🔁', recycle: '♻️',
    red_circle: '🔴', orange_circle: '🟠', yellow_circle: '🟡', green_circle: '🟢', blue_circle: '🔵', purple_circle: '🟣', flag: '🚩',
  }).map(([name, character]) => Object.freeze({ name, character })));

  /**
   * The mentions in one comment box (#1376): written as @ and the person's name while typed, kept as a mention of the
   * person, `[@Name](mention:<id>)`, when saved, as a description keeps one. When two people mentioned have one name,
   * the later is written with a number, "Name (2)", so each mention stays its own person. `nameOf` is a person's name
   * by their id. An Agent (#1384) is mentioned the same way, picked as `{ id, name, agent: true }` and kept as
   * `[@Name](agent:<id>)`; `nameOf` is given its id as `agent:<id>`. A Plan card or a board (#2455) is picked as
   * `{ id, name, kind: 'card' | 'board' }`, kept as `[@Name](card:<id>)` or `[@Name](board:<id>)` (the Add-on writes
   * `@card` or `@board` in place of its name), and `nameOf` is given `card:<id>` or `board:<id>`.
   */
  function mentions(nameOf) {
    /** Each mention written, by what follows its @, and who it is: a person's id, or `agent:`, `card:` or `board:` and its id. */
    const picked = new Map();
    const keyOf = one => one.agent ? `agent:${one.id}` : one.kind ? `${one.kind}:${one.id}` : one.id;
    /** What follows the @ of a mention (the same each time they are mentioned in the box). */
    const handle = person => {
      const key = keyOf(person);
      for (const [written, id] of picked) if (id === key) return written;
      let written = person.name;
      for (let n = 2; picked.has(written); n++) written = `${person.name} (${n})`;
      picked.set(written, key);
      return written;
    };
    const escape = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const stored = new RegExp(`\\[@[^\\]\\n]*\\]\\((mention|agent|card|board):(${uuid})\\)`, 'gi');
    return {
      handle,
      /** A saved comment's text as the box shows it. */
      written: body => String(body).replace(stored, (_, kind, id) => {
        const said = kind.toLowerCase();
        const one = { id: id.toLowerCase(), agent: said === 'agent', kind: said === 'card' || said === 'board' ? said : undefined };
        return `@${handle({ ...one, name: nameOf(keyOf(one)) })}`;
      }),
      /** The box's text as kept: each mention whose name is still written after an @, as a mention of the person, Agent, card or board. */
      kept: text => {
        let out = String(text).trim();
        for (const [written, key] of [...picked].sort((one, other) => other[0].length - one[0].length)) {
          // A mention starts a word: the @ of an address (team@Sara.example) is not one.
          out = out.replace(new RegExp(`(?<![\\p{L}\\p{N}_.+\\-\\[])@${escape(written)}(?![\\p{L}\\p{N}_])`, 'gu'),
            () => `[@${nameOf(key).replace(/[[\]]/g, '')}](${/^(agent|card|board):/.test(key) ? key : `mention:${key}`})`);
        }
        return out;
      },
      clear: () => picked.clear(),
    };
  }
  globalThis.planBoardMarkdown = Object.freeze({ read, direction, emoji, mentions });
})();
