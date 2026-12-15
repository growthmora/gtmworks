import { routePermissions, actionPermissions } from './route-permissions.mjs';

// Who changes each section a reader below Manager sees read only (#3404), from the permission of the change itself in
// lib/route-permissions.mjs, so the note never says "Administrator only" where a Manager changes it too: the Company's
// name and the Providers are an Administrator's; the Members' Roles, Company knowledge, Routines and Learning's Skills
// are the Managers' as well. Read on the server alone, so the table stays out of the browser's bundle.
export const sectionChanges = {
  company: ['route', 'app/api/company-name/route.ts', 'POST'],
  models: ['route', 'app/api/provider-keys/route.ts', 'POST'],
  members: ['action', 'changeMember'],
  knowledge: ['action', 'saveCompanyKnowledge'],
  routines: ['route', 'app/api/agent-routines/route.ts', 'POST'],
  learning: ['action', 'writeSkill'],
};

// The read-only note's key for a section, named by who changes it: Administrators and Managers, or Administrators alone.
export function readOnlyNote(section) {
  const change = sectionChanges[section];
  if (!change) return 'settingsRO';
  const [kind, name, method] = change;
  const required = kind === 'route' ? routePermissions[name]?.[method] : actionPermissions[name];
  return required === 'manager' ? 'settingsROManagers' : 'settingsRO';
}
