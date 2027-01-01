import { sectionAsks } from '../device-section-asks.mjs';

export const inbox = /** @type {const} */ ({
 inbox: { path: 'approvals', asks: ['view', ...sectionAsks] },
});
