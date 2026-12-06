// What a board's page holds that more than one of its areas changes (#1701): the board as last read, what is open
// on it (a composer, a menu, the open card's popover and editors), the writes under way, and the board menu's panels.
// Each name is set, with its first value and what it means, where its area declares it (Object.assign(held, …)).
export const held = {};
