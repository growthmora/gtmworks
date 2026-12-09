// A Kanban board's slug (#2162), as the Engine's own POST/PATCH/DELETE /boards routes read it: lowercase letters,
// digits, hyphens and underscores, 1 to 64, not starting with a hyphen or underscore (kanban_db.py
// _normalize_board_slug). `default` is the Engine's board that always exists. The browser keeps the slug a person chose;
// every Kanban call carries it, and gtmworks never calls the Engine's /boards/{slug}/switch.
export const boardSlugPattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;

/** A slug as the Engine reads it, or null for anything else. @param {unknown} value */
export function boardSlugOf(value) {
  return typeof value === 'string' && boardSlugPattern.test(value) ? value : null;
}

/** The board a request names, or `default` when it names none. @param {unknown} value */
export const boardOf = value => boardSlugOf(value) ?? 'default';
