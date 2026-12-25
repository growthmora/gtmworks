import type { NodeProps } from '@xyflow/react';
import { say } from '../../words';
import { Card } from '../card';
import type { FlowNode } from '../store';

/** A sticky note (#5052). */
export const Note = (of: NodeProps<FlowNode>) => <Card of={of} className="wb-note-card" empty={say('writeNote')} fits />;
