import { readOrder } from './read-order.js';
import { api, el, failedWith, later, say, t, tn } from './shared.js';

// Create › Create board with AI (#2451, design-reference-plan-board a/header-menus.html #create-ai): the person
// describes a board, the Company's main Agent proposes one (its name, its lists and their cards) through the AI acts'
// path (store/acts.mjs, act `board`), and the person makes it under their own name or discards it. Nothing is made until
// they press Create board. Offered to whoever the main Agent acts for and may make a board: never a Viewer, a Guest or a
// visitor (the store refuses them as well).

/** Whether the person may ask the main Agent for a board: a Member who makes boards, while the Company's AI is on (#3704). */
export const mayAskBoard = () => !['viewer', 'guest', 'visitor', ''].includes(document.body.dataset.role ?? '') && document.body.dataset.companyAi !== 'off';

const working = act => act?.state === 'waiting' || act?.state === 'working';
/** gtmworks's Providers, where an Administrator connects a model, outside the Add-on's frame. */
const providers = () => new URL('../../settings?section=models', document.baseURI).href;

/**
 * The panel, as menus.js draws a panel. `redraw` draws it again in place; `isOpen` says whether it is still the one shown,
 * so a Run that ends after the menu closed is read when it opens again, not polled meanwhile.
 * @param {{redraw:()=>void,isOpen:()=>boolean,close:()=>void}} menu
 */
export function createAiPanel(menu) {
  const st = { act: undefined, administrator: false, text: '', said: '', busy: false, tries: 0, timer: 0 };
  const poll = () => {
    clearTimeout(st.timer);
    if (!working(st.act)) return;
    st.timer = setTimeout(async () => {
      if (!menu.isOpen()) return;
      st.tries += 1;
      await read();
      if (menu.isOpen()) menu.redraw();
    }, later(Math.min(st.tries, 3)));
  };
  const actReads = readOrder();
  const read = async () => {
    try {
      const taken = await actReads.take(() => api('GET', 'board-acts'));
      // The draft was asked for, or decided, while this read was on its way: that answer is the newer one.
      if (!taken) return poll();
      const answer = taken.answer;
      st.act = answer.act; st.administrator = answer.administrator;
    } catch (error) { st.act ??= null; st.said = failedWith(error); }
    poll();
  };
  const ask = async () => {
    if (st.busy || !st.text.trim()) return;
    st.busy = true; st.said = '';
    menu.redraw();
    try {
      st.act = await api('POST', 'board-acts', { prompt: st.text.trim() });
      actReads.fence();
      st.tries = 0;
      say(t('boardDrafting'));
    } catch (error) { st.said = failedWith(error); }
    st.busy = false;
    menu.redraw();
    document.getElementById(st.said ? 'ai-text' : 'ai-status')?.focus();
    poll();
  };
  const decide = async how => {
    if (st.busy) return;
    st.busy = true; st.said = '';
    menu.redraw();
    try {
      const answer = await api('POST', `acts/${st.act.id}/${how}`);
      actReads.fence();
      st.busy = false;
      if (how === 'add') {
        say(t('boardMade', answer.board.name));
        menu.close();
        location.assign(new URL(`b/${answer.board.id}`, document.baseURI).href);
        return;
      }
      st.act = null; st.text = '';
      say(t('boardDiscarded'));
      st.said = t('boardDiscarded');
    } catch (error) { st.busy = false; st.said = failedWith(error); }
    menu.redraw();
    document.getElementById('ai-text')?.focus();
  };
  const startAgain = async () => {
    // An ended act with nothing to make is dismissed, so the next description asks a new one.
    if (st.act) await api('POST', `acts/${st.act.id}/dismiss`).catch(() => {});
    st.act = null; st.said = '';
    menu.redraw();
    document.getElementById('ai-text')?.focus();
  };

  const form = () => {
    const text = el('textarea', { id: 'ai-text', class: 'textarea ai-text', rows: 4, maxlength: 1000, placeholder: t('describeIdeaPh'), disabled: st.busy });
    text.value = st.text;
    const go = el('button', { type: 'button', class: 'btn btn-primary btn-block', id: 'ai-generate', disabled: st.busy || !st.text.trim(), onclick: ask }, t('generateBoard'));
    text.addEventListener('input', () => { st.text = text.value; go.disabled = !st.text.trim(); });
    text.addEventListener('keydown', event => { if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) { event.preventDefault(); ask(); } });
    return [el('label', { class: 'menu-field-label', for: 'ai-text', text: t('describeIdea') }), text, go];
  };
  const proposal = plan => {
    const cards = plan.lists.reduce((all, list) => all + list.cards.length, 0);
    return el('div', { class: 'ai-proposal', id: 'ai-proposal' },
      el('p', { class: 'menu-section', text: t('boardProposed') }),
      el('p', { class: 'ai-name', id: 'ai-name', dir: 'auto', text: plan.name }),
      el('p', { class: 'menu-sub', text: t('boardProposedCount', tn(plan.lists.length, 'countLists', String(plan.lists.length)), tn(cards, 'countCards', String(cards))) }),
      el('ol', { class: 'ai-lists', id: 'ai-lists' }, ...plan.lists.map(list => el('li', { dir: 'auto' },
        el('span', { class: 'ai-list-name', text: list.name }),
        // Each card with its description: what the person makes is all they read here.
        list.cards.length ? el('ul', { class: 'ai-cards' }, ...list.cards.map(card => el('li', { dir: 'auto' },
          el('span', { class: 'ai-card-name', text: card.name }),
          card.description ? el('p', { class: 'ai-card-description menu-sub', dir: 'auto', text: card.description }) : null))) : null))),
      el('div', { class: 'ai-actions' },
        el('button', { type: 'button', class: 'btn btn-primary', id: 'ai-make', disabled: st.busy, onclick: () => decide('add') }, t('boardMake')),
        el('button', { type: 'button', class: 'btn', id: 'ai-discard', disabled: st.busy, onclick: () => decide('dismiss') }, t('boardDiscard'))));
  };
  const ended = act => {
    const said = act.state === 'noModel'
      ? el('p', { class: 'ai-said', id: 'ai-ended', role: 'alert' }, t('actNoModel'), ' ',
        st.administrator ? el('a', { class: 'link', href: providers(), target: '_top', text: t('actNoModelAdd') }) : t('actNoModelAsk'))
      : el('p', { class: 'ai-said', id: 'ai-ended', role: 'alert', text: t(act.state === 'completed' ? 'boardAiEmpty' : 'boardAiFailed') });
    return [said, el('button', { type: 'button', class: 'btn btn-block', id: 'ai-again', onclick: startAgain }, t('boardAiAgain'))];
  };

  return {
    kind: 'create-ai', title: t('createBoardAI'), label: t('createBoardAI'),
    open: () => { if (st.act === undefined) read().then(() => { if (menu.isOpen()) menu.redraw(); }); },
    render: () => {
      const body = el('div', { class: 'ai-body' });
      const act = st.act;
      if (act === undefined) body.append(el('p', { class: 'menu-sub', role: 'status', id: 'ai-status', text: t('aiLoading') }));
      else if (working(act)) body.append(el('p', { class: 'ai-said', role: 'status', id: 'ai-status', tabindex: '-1', text: t('boardDrafting') }));
      else if (act && act.state === 'completed' && act.suggestion?.lists) body.append(proposal(act.suggestion));
      else if (act) body.append(...ended(act));
      else body.append(...form());
      if (st.said) body.append(el('p', { class: 'ai-said', id: 'ai-problem', role: 'status', text: st.said }));
      return body;
    },
  };
}
