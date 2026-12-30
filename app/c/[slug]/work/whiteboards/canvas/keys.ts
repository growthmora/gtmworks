// What a key does on the map with a node chosen (#5050), read by the key's place where its letter would differ: on an Arabic
// keyboard Ctrl+Z is still the key Z. A key that would write a letter opens the node, and the browser writes it there itself.
export type Command = 'child' | 'beside' | 'open' | 'edit' | 'type' | 'remove' | 'fold' | 'undo' | 'redo' | 'leave' | 'left' | 'right' | 'up' | 'down' | 'moveLeft' | 'moveRight' | 'moveUp' | 'moveDown' | 'nudgeLeft' | 'nudgeRight' | 'nudgeUp' | 'nudgeDown' | 'sizeLeft' | 'sizeRight' | 'sizeUp' | 'sizeDown' | 'next' | 'before' | 'all' | 'duplicate';
type Key = { key: string, code: string, ctrlKey: boolean, metaKey: boolean, altKey: boolean, shiftKey: boolean, getModifierState?: (key: string) => boolean };
const plain: Record<string, Command> = { Tab: 'child', Enter: 'beside', F2: 'edit', Delete: 'remove', Backspace: 'remove', ' ': 'fold', Escape: 'leave', ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down', PageDown: 'next', PageUp: 'before' };
const arrows = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'];

export function commandOf(event: Key): Command | null {
 const { key, code, altKey, shiftKey } = event; const command = event.ctrlKey || event.metaKey;
 if (command && !altKey) {
  const letter = /^[a-z]$/i.test(key) ? key.toLowerCase() : code.replace(/^Key/, '').toLowerCase();
  return letter === 'z' ? shiftKey ? 'redo' : 'undo' : letter === 'y' && !shiftKey ? 'redo' : letter === 'a' && !shiftKey ? 'all' : letter === 'd' && !shiftKey ? 'duplicate' : null;
 }
 // AltGr writes letters on some keyboards and is told as Ctrl and Alt together.
 const writes = key === 'Process' || key.length === 1 && key !== ' ' || key.length > 1 && key.charCodeAt(0) > 127;
 if (event.getModifierState?.('AltGraph')) return writes ? 'type' : null;
 if (command) return null;
 if (altKey) return arrows.includes(key) ? `${shiftKey ? 'nudge' : 'move'}${key.slice(5)}` as Command : null;
 if (writes) return 'type';
 if (shiftKey && arrows.includes(key)) return `size${key.slice(5)}` as Command;
 if (shiftKey && key === 'Enter') return 'open';
 if (shiftKey && key !== ' ') return null;
 return plain[key] ?? null;
}
