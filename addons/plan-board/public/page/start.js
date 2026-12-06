import { start as card } from './card.js';
import { start as cardKeys } from './card-keys.js';
import { start as comments } from './comments.js';
import { start as drag } from './drag.js';
import { start as sharing } from './sharing.js';
import { start as boardMenu } from './board-menu.js';
import { start as live } from './live.js';

// A board's page (#1701): every area of the board read, then each one's listeners and first drawing set going, in the
// order the page has always set them going; the live socket last, which reads the board once it says hello.
card();
cardKeys();
comments();
drag();
sharing();
boardMenu();
live();
