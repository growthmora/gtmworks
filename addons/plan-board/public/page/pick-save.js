import { el, t } from './shared.js';
import { drawBoardMenu } from './board-menu.js';
import { held } from './state.js';

/**
 * A select with Save beside it, in a panel of the board menu (#5887, #5891): a closed select changes with each arrow
 * press, so what is picked is kept apart from what is named until Save, which is off while the two are the same.
 * @param {{id:string,label:string,none:string,options:()=>{id:string,name:string}[],named:()=>string,save:(picked:string|null)=>Promise<string|null>,saved:string}} of
 * the select's id; the messages of its label, of its choice of nothing and of a save done; what may be picked; the one
 * named now, '' for none; and the save itself, answering why it was refused, in words, or null
 */
export function pickAndSave({ id, label, none, options, named, save, saved }) {
  let saving = false;
  /** What is picked and not yet saved, kept over the panel's redraws; null while nothing is. @type {string|null} */
  let picked = null;
  /** What was named when the panel was last drawn. */
  let drawnWith = '';
  const gone = () => Boolean(picked) && !options().some(one => one.id === picked);
  async function send(value) {
    saving = true;
    held.menuSaid = '';
    drawBoardMenu();
    const refused = await save(value || null);
    held.menuSaid = refused ?? t(saved);
    if (refused === null) picked = null;
    saving = false;
    drawBoardMenu();
    document.getElementById(id)?.focus();
  }
  return {
    open: () => { picked = null; },
    /** Whether a change from elsewhere draws the panel again: another one named, or the one picked gone. No other does, so a select held open stays open. */
    live: () => !saving && (drawnWith !== named() || gone()),
    draw(body) {
      drawnWith = named();
      if (picked === drawnWith || gone()) picked = null;
      const shown = picked ?? drawnWith;
      const select = el('select', { id, disabled: saving, onchange: () => { picked = select.value === named() ? null : select.value; button.disabled = picked === null; } },
        el('option', { value: '', selected: !shown, text: t(none) }), options().map(one => el('option', { value: one.id, selected: one.id === shown, dir: 'auto', text: one.name })));
      const button = el('button', { type: 'button', class: 'primary pick-save', id: `save-${id}`, disabled: saving || select.value === named(), text: t('save'), onclick: () => send(select.value) });
      // Save turned off under the keyboard by a change from elsewhere: the select takes it, so it stays in the menu.
      if (button.disabled && document.activeElement?.id === button.id) queueMicrotask(() => select.focus());
      body.append(el('label', { for: id, text: t(label) }), el('div', { class: 'row' }, select, button));
    },
  };
}
