import { sharedSpace } from '../lib/shared-skills.mjs';
import { laneRunAsync } from './fresh-seed';
import type { laneHermes } from './lane-hermes';

type Fake = Awaited<ReturnType<typeof laneHermes>>;
type EngineProfile = Parameters<Fake['settings']['profiles']['set']>[1];

/** A test Company's shared space, as the worker gives every Company one before its main Agent's profile
 * (lib/shared-skills.mjs `makeSharedSpace`, then `record_shared_space`): the `cs-<hex>` profile in the fake Engine and the
 * Company's `company_shared_spaces` row. Since #2965 an Owner's Models and Providers are unread without it, and a spec
 * that built it by hand and missed one half lost them (#3019, #3020), so every spec gives its Company one here (#2939).
 * `profile` sets what the space's profile holds over an empty one (a provider, a model, keys); a spec no Engine serves passes
 * no fake and gets the row alone. Answers the space's name. */
export async function giveSharedSpace(fake: Fake | null, company: string, profile: Partial<EngineProfile> = {}): Promise<string> {
  const space = sharedSpace(company);
  fake?.settings.profiles.set(space, { soul: '', provider: 'auto', model: '', key: fake.settings.key, config: {}, credentials: {}, ...profile });
  await laneRunAsync(`select public.record_shared_space('${company}','/opt/data/profiles/${space}/skills')`);
  return space;
}
