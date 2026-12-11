import { readCompanySkills } from './company-skills.mjs';

// The Skills each Agent the reader sees has switched on, for the Connect apps search's empty state (#2515): name,
// description and whether it is the Company's shared one, read now from each profile in the Engine through the same read Settings and the Skills page use, and
// kept nowhere. An Agent the reader does not see is not in it (readCompanySkills asks the database which they see); an
// Agent whose profile cannot be read has `skills: null`, never an empty list. `found` is a read that reached the Engine.
/** @param {any} db @param {{company:string}} request */
export async function readAppSkills(db, { company }) {
  const agents = await readCompanySkills(db, { company }).catch(() => null);
  if (!agents) return { state: 'failed', agents: null };
  return {
    state: 'found',
    agents: agents.map(({ id, name, skills }) => ({ id, name, skills: skills && skills.filter(skill => skill.enabled).map(({ name, description, shared }) => ({ name, description, shared })) })),
  };
}
