import { expect, test } from 'vitest';
import '@/app/globals.css';
import '@/app/tokens.css';
import '@/app/shell.css';

// A closed dialog the server draws is hidden by shell.css itself, before any dialog's own lazily loaded CSS arrives
// (#1414): until then nobody can see it, type into it or press in it. The copied Radix dialog, a div, keeps its box.
test('shell.css alone hides a closed gw modal dialog and shows it once open', () => {
 const host = document.createElement('div');
 host.innerHTML = '<dialog class="gw modal modal--sm"><input aria-label="Title"></dialog><div class="gw modal" role="dialog"></div>';
 document.body.append(host);
 const dialog = host.querySelector('dialog')!, radix = host.querySelector('div.gw.modal')!;
 expect(getComputedStyle(dialog).display).toBe('none');
 expect(getComputedStyle(radix).display).toBe('block');
 dialog.showModal();
 expect(getComputedStyle(dialog).display).toBe('block');
 dialog.close();
 expect(getComputedStyle(dialog).display).toBe('none');
 host.remove();
});
