// The areas of what draws the moved screens (device/screens.tsx), one line for each file beside this one, in the order of their names.
// An area whose screens are still to move has its name alone: its line goes under that name, so two tickets that each open their area's
// first screen never write beside each other (#5865).

// activity-log
export { activityLog } from './activity-log';

// agents
export { agents } from './agents';

// all-conversations
export { allConversations } from './all-conversations';

// conversation
export { conversation } from './conversation';

// home
export { home } from './home';

// inbox
export { inbox } from './inbox';

// kanban-board
export { kanbanBoard } from './kanban-board';

// library
export { library } from './library';

// numbers
export { numbers } from './numbers';

// plan-board
export { planBoard } from './plan-board';

// routines
export { routines } from './routines';

// settings
export { settings } from './settings';

// skills
export { skills } from './skills';

// team-chat
export { teamChat } from './team-chat';

// whiteboards
export { whiteboards } from './whiteboards';
