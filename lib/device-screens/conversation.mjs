export const conversation = /** @type {const} */ ({
 conversation: { path: 'conversations/:id', asks: ['tab', 'first', 'invites'] },
 'new-chat': { path: 'chat/:agent?', asks: ['new', 'tab', 'first', 'invites', 'project', 'role', 'back', 'say', 'q', 'cat'] },
});
