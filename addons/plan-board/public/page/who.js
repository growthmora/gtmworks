import { boardPage } from './shared.js';

// Who the person is on this board (#1370, #1701): their role on it, and whether they are a visitor or one of its members.
export const role = boardPage.dataset.role || null;
export const isAdmin = role === 'admin';
export const visiting = boardPage.dataset.visitor === 'true';
export const me = { member: boardPage.dataset.member === 'true' };
