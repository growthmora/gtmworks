import { roleAtLeast } from './member-roles.mjs';

export function canCreateCard({role}) {
 return roleAtLeast(role,'contributor');
}
