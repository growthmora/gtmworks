import { isOlder } from './older-plugin.mjs';
import { manage, reachable, refusal } from './wire.mjs';

// An Agent profile's quick commands (#3707 closing slice): the Engine keeps them in its profile's config.yaml as
// `quick_commands`; its CLI and chat socket resolve an alias to the gtmworks command it names. It also has a shell
// (`type: exec`), which gtmworks never writes or runs (ADR 0018); only aliases are listed, added and removed here, and
// another key already in the profile's file stays as it is. The Engine's HTTP config route merges and cannot delete a
// key, so the writes go through gtmworks's own plugin route (gtmworks-plugin/quick_commands.py, ADR 0039).
const path = connection => `/api/plugins/gtmworks/quick-commands?profile=${encodeURIComponent(connection.profile)}`;
const quickName = /^[a-z0-9][a-z0-9_-]{0,31}$/;
// A target is a gtmworks command with optional fixed words, as one typed: `/goal Write the weekly report`.
const quickTarget = /^\/[a-z][a-z0-9_-]{0,31}(?: [^\u0000-\u001f\u007f]{1,200})?$/;
const listOf = rows => (Array.isArray(rows) ? rows : []).flatMap(row => {
 const name = typeof row?.name === 'string' ? row.name : '';
 const target = typeof row?.target === 'string' ? row.target : '';
 return quickName.test(name) && quickTarget.test(target) ? [{ name, target }] : [];
});
const none = state => ({ state, commands: null });

/** One profile's alias quick commands, read from the Engine through gtmworks's plugin. @param {any} connection */
export async function readQuickCommands(connection) {
 if (!reachable(connection)) return none('unreachable');
 try {
  const { response, result } = await manage(connection, path(connection));
  if (response.status === 404 && !isOlder(response)) return none('missing');
  if (!response.ok) return none(refusal(response));
  if (!result || !Array.isArray(result.commands)) return none('failed');
  return { state: 'found', commands: listOf(result.commands) };
 } catch { return none('unreachable'); }
}

/** Add one alias quick command to a profile. @param {any} connection @param {{name:string,target:string}} input */
export async function addQuickCommand(connection, { name, target }) {
 const none = state => ({ state, commands: null });
 if (typeof name !== 'string' || !quickName.test(name) || typeof target !== 'string' || !quickTarget.test(target.trim())) return none('invalid');
 const cleaned = target.trim();
 if (cleaned.split(/\s+/)[0] === `/${name}`) return none('invalid');
 if (!reachable(connection)) return none('unreachable');
 try {
  const { response, result } = await manage(connection, path(connection), { method: 'PUT', timeout: 15000, body: { name, target: cleaned } });
  if (response.status === 409) return none('exists');
  if (response.status === 400 || response.status === 422 && !isOlder(response)) return none('invalid');
  if (!response.ok || result?.ok !== true) return none(refusal(response));
  const after = await readQuickCommands(connection);
  return after.state !== 'found' ? none(after.state) : { state: 'saved', commands: after.commands };
 } catch { return none('unreachable'); }
}

/** Remove one alias quick command from a profile. @param {any} connection @param {string} name */
export async function removeQuickCommand(connection, name) {
 const none = state => ({ state, commands: null });
 if (typeof name !== 'string' || !quickName.test(name)) return none('invalid');
 if (!reachable(connection)) return none('unreachable');
 try {
  const { response, result } = await manage(connection, `${path(connection)}&name=${encodeURIComponent(name)}`, { method: 'DELETE', timeout: 15000 });
  if (response.status === 404 && !isOlder(response)) return none('missing');
  if (!response.ok || result?.ok !== true) return none(refusal(response));
  const after = await readQuickCommands(connection);
  return after.state !== 'found' ? none(after.state) : { state: 'saved', commands: after.commands };
 } catch { return none('unreachable'); }
}
