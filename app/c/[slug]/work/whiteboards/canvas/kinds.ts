import type { NodeTypes } from '@xyflow/react';
import { Arrow } from './kinds/arrow';
import { Frame } from './kinds/frame';
import { Image } from './kinds/image';
import { Note } from './kinds/note';
import { Shape } from './kinds/shape';
import { Text } from './kinds/text';
import { Topic } from './kinds/topic';

// How each kind of thing on a whiteboard is drawn (#5050), each a file of its own in `kinds/` and its line here in the group
// it belongs to in lib/whiteboards/kinds.mjs, which says what it holds. A kind with no drawing here is left out of the page.
export const drawings: NodeTypes = {
 // Nodes of the mind map.
 topic: Topic,

 // Things placed anywhere.
 note: Note,
 shape: Shape,
 text: Text,
 frame: Frame,
 image: Image,

 // What joins two things: its label, its line is drawn with the map's (./lines.tsx).
 arrow: Arrow,

};
