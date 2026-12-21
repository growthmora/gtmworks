// Pairs name corresponding rendered elements. A missing counterpart appears in the report.
const shell = {
  rail: ['.rail', '.shell-rail'],
  tabs: ['.tabbar', '.shell-tabbar'],
  top: ['.topbar', '.shell-top'],
  phoneTop: ['.m-top', '.m-top'],
  context: ['.ctx', '#sidebar'],
  head: ['.page-head', '.frame-head'],
  title: ['.ph-title', '.page-title'],
  content: ['.page-body', '.app-content'],
  agents: ['.astrip', '.astrip'],
  searchButton: ['.tb-search', '.top-search'],
  askLead: ['.ask-lead', '.top-lead'],
};
const chat = {
  // Team chat owns its title inside the page. The outer frame holds the phone navigation.
  head: ['.page-head', '.team-chat .chat__top'],
  title: ['.ph-left > .btn-fill', '.team-chat .head-pill'],
  content: ['.page-body', '.team-body'],
  messages: ['.chat-scroll', '.team-chat .transcript'],
  composer: ['.composer-wrap .composer', '.composer'],
  goal: ['[data-shelf]', '[data-shelf]'],
};
const screenParts = {
  chats: chat, phone: chat,
  // Work's views name their own face on their root (app/board.css), not on the frame's content box.
  inbox: { content: ['.page-body', '.work-root'], items: ['.ibx', '.work-root'] },
  // The Plan board Add-on draws its own head and body inside its frame; under the head, what shows is the board's floor.
  plan: { head: ['.page-head', '.board-head'], content: ['.board-wrap', '#canvas'], board: ['.board-wrap', '#canvas'] },
  // The Add-on draws the boards home's own head row inside its frame (addons/plan-board/public/work-home.css).
  'boards-home': { head: ['.page-head', '.work-head'], title: ['.ph-title', '.wh-title'], content: ['.page-body', '.hm-wrap'],
    boards: ['.hm-grid', '.btiles'], templates: ['.hm-tpls', '.templates .tpl-grid'], template: ['.hm-tpl', '.templates .tpl-tile'] },
  // The card opens over the board, whose own head and floor the Add-on draws inside its frame, as on Plan.
  card: { head: ['.page-head', '.board-head'], content: ['.board-wrap', '#canvas'], card: ['.peek', '.card-window'] },
  // The columns' sunken floor: the prototype's .kboard, gtmworks's .board-cols.
  kanban: { content: ['.page-body', '.work-root'], board: ['.kboard', '.board-cols'], task: ['.peek', 'dialog.cw'] },
  // Lead's dock opens beside the board: its head and floor are the Add-on's, as on Plan.
  dock: { head: ['.page-head', '.board-head'], content: ['.board-wrap', '#canvas'], dock: ['.dock', '.lead-dock'] },
  // ⌘K opens over the board: its head and floor are the Add-on's, as on Plan.
  search: { head: ['.page-head', '.board-head'], content: ['.board-wrap', '#canvas'], palette: ['.cmdk', '.pal'] },
  // The Agents place names its own face on its page (app/agents-place.css), not on the frame's content box.
  agents: { content: ['.page-body', '.ag-page'], grid: ['.ag-grid', '.ag-grid'], filters: ['.ag-listbar', '.ag-page .sl-bar'],
    copyPanel: ['.ag-sec:has([data-act="pfExportTeam"])', 'section:has(> h2:text-is("Copy Agents between Companies")), .ag-sec:has(h3:text-is("Copy Agents between Companies"))'] },
  // An Agent's page names its own face on its page, as the list does.
  agent: { content: ['.page-body', '.ag-page'], agentTabs: ['.ag-tabs', '.ag-tabs'] },
  // Settings' page root, main.sov-root, names its own face (#3844); its panel is the section list and the open section.
  settings: { content: ['.page-body', '.sov-root'], panel: ['.st-panel', '.sov'] },
};

export async function measure(page, screen, side) {
  const result = {};
  for (const [name, pair] of Object.entries({ ...shell, ...screenParts[screen] })) {
    const selector = pair[side];
    if (name === 'phoneTop' && page.viewportSize().width > 720) continue;
    result[name] = null;
    for (const frame of page.frames()) {
      const item = frame.locator(selector).filter({ visible: true }).first();
      if (!await item.count()) continue;
      const box = await item.boundingBox();
      const viewport = page.viewportSize();
      // A part kept for the reader only (clipped to 1 px, or inside a box that is) is not drawn.
      if (!box || box.width <= 1 || box.height <= 1 || box.x + box.width <= 0 || box.x >= viewport.width || box.y + box.height <= 0 || box.y >= viewport.height) continue;
      const styles = await item.evaluate(el => {
        const css = getComputedStyle(el);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        const rgba = value => {
          ctx.clearRect(0, 0, 1, 1);
          ctx.fillStyle = value;
          ctx.fillRect(0, 0, 1, 1);
          return Array.from(ctx.getImageData(0, 0, 1, 1).data).join(',');
        };
        const colors = { backgroundColor: rgba(css.backgroundColor), color: rgba(css.color) };
        return { ...colors, ...Object.fromEntries(['fontFamily', 'fontSize', 'fontWeight', 'padding', 'gap'].map(key => [key, css[key]])) };
      });
      result[name] = { ...box, ...styles };
      break;
    }
  }
  return result;
}

export function differences(reference, built) {
  const changes = [];
  for (const [name, expected] of Object.entries(reference)) {
    const actual = built[name];
    if (!expected || !actual) {
      if (expected !== actual) changes.push({ name, visibility: actual ? 'built only' : 'reference only' });
      continue;
    }
    for (const [property, value] of Object.entries(expected)) {
      // Sample titles wrap and grow with their words. Compare the typography on
      // the title and the geometry on the page head containing it.
      if (name === 'title' && ['x', 'y', 'width', 'height'].includes(property)) continue;
      const equal = typeof value === 'number' ? Math.abs(actual[property] - value) <= 4 : actual[property] === value;
      if (!equal) changes.push({ name, property, reference: value, built: actual[property] });
    }
  }
  return changes;
}
