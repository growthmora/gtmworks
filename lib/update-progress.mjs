// Update now's progress window (#3098), its rules apart from how it is drawn (app/update-progress.tsx). The state is what
// the updater on the host writes and /api/install-update answers to the install owner: the attempt, the stage the update
// is in with what it has done of a known total, and how a failed one ended. Nothing here is guessed: no percentage
// without a total the host counted, no step the host did not report, no rollback the host did not confirm.

/**
 * @typedef {'download'|'backup'|'install'|'start'|'check'} StageName
 * @typedef {{ name: string, done: number|null, total: number|null, unit: string|null, at: string|null }} HostStage
 * @typedef {{ button: boolean, state: 'idle'|'requested'|'updating'|'updated'|'current'|'failed', version: string|null,
 *   changedAt: string, attempt?: number, generation?: number, stage?: HostStage|null,
 *   recovery?: 'kept'|'restored'|'unconfirmed'|null, reason?: 'space'|'interrupted'|'unfinished'|null,
 *   backup?: { failedAt: string, lastGoodAt: string|null }|null, agents?: { company: string, why: string }[]|null, pages?: string|null,
 *   disk?: { freeMb: number, since: string }|null, updaterStopped?: string|null }} InstallUpdateState
 */

/** The stages an update goes through, in order (scripts/get.sh and scripts/install.sh report them). @type {StageName[]} */
const stageNames = ['download', 'backup', 'install', 'start', 'check'];
const units = ['engines', 'checks'];

/** Whether the update still runs: waiting for the host (`requested`) or underway (`updating`). */
export const running = state => state === 'requested' || state === 'updating';

/**
 * The state the page follows after a read: a read of an earlier generation than the one followed (a restore replaced
 * the database with an older snapshot, whose attempt can be lower) never replaces it, and neither does a read of an
 * earlier attempt in the same generation (sent before the request was recorded, or answered late). A later one, or one
 * from an older host whose database has neither, is taken.
 * @param {InstallUpdateState|null|undefined} followed
 * @param {InstallUpdateState} read
 */
export function followRead(followed, read) {
 if (!followed) return read;
 // The install's generation counts its restores (#3168), so a restored history is told from a late answer in this one.
 if (typeof followed.generation === 'number' && typeof read.generation === 'number' && read.generation !== followed.generation)
  return read.generation > followed.generation ? read : followed;
 if (typeof followed.attempt !== 'number' || typeof read.attempt !== 'number') return read;
 return read.attempt < followed.attempt ? followed : read;
}

/** @param {InstallUpdateState} state */
const stageOf = state => state.stage && stageNames.includes(/** @type {StageName} */ (state.stage.name)) ? state.stage : null;

/**
 * What the bar measures, only while the update runs and only from a count the host made of a known total: its done,
 * total and unit, and the share done as a whole percent. null for a stage with no known total, a request still waiting
 * for the host, a host that reports no stage, or a count it could not have made.
 * @param {InstallUpdateState} state
 */
export function measured(state) {
 const stage = stageOf(state);
 if (state.state !== 'updating' || !stage) return null;
 const { done, total, unit } = stage;
 if (!Number.isInteger(done) || !Number.isInteger(total) || !units.includes(unit ?? '')) return null;
 if (/** @type {number} */ (total) <= 0 || /** @type {number} */ (done) < 0 || /** @type {number} */ (done) > /** @type {number} */ (total)) return null;
 return { done: /** @type {number} */ (done), total: /** @type {number} */ (total), unit: /** @type {'engines'|'checks'} */ (unit), percent: Math.round(/** @type {number} */ (done) / /** @type {number} */ (total) * 100) };
}

/**
 * Each stage as done, the one now, or next, from the stage the host reported; none when it reported none.
 * @param {InstallUpdateState} state
 * @returns {[StageName, 'done'|'now'|'next'][]}
 */
export function stageSteps(state) {
 const stage = stageOf(state);
 if (state.state !== 'updating' || !stage) return [];
 const now = stageNames.indexOf(/** @type {StageName} */ (stage.name));
 return stageNames.map((name, index) => [name, index < now ? 'done' : index === now ? 'now' : 'next']);
}

/**
 * How an update ended, or null while it runs or when there is none. A failure names the stage it stopped in (null when
 * the host did not say), its reason (the host's code, else its stage, else unknown), how the previous version was left
 * (unconfirmed unless the host said it was kept or put back) and the next action: try again later when the previous
 * version serves, wait for the updater to finish it when the install stayed on the new release's files (#3411), or have
 * the install repaired when that is not confirmed.
 * @param {InstallUpdateState} state
 */
export function outcomeOf(state) {
 if (state.state === 'updated' || state.state === 'current') return { kind: state.state, version: state.version };
 if (state.state !== 'failed') return null;
 const stage = stageOf(state)?.name ?? null;
 const recovery = state.recovery === 'kept' || state.recovery === 'restored' ? state.recovery : 'unconfirmed';
 const reason = state.reason === 'space' || state.reason === 'interrupted' || state.reason === 'unfinished' ? state.reason : stage ?? 'unknown';
 const next = reason === 'unfinished' ? 'finish' : recovery === 'unconfirmed' ? 'repair' : 'retry';
 return { kind: 'failed', version: state.version, stage, reason, recovery, next };
}

/**
 * The turn an update took between two reads the page followed (#3409), which the toast says once: it started (it waits
 * for the host or runs, where it did neither), or it ended, and how. The first read of a page is no turn: what happened
 * before the page came is the sidebar's dot to say.
 * @param {InstallUpdateState|null|undefined} before
 * @param {InstallUpdateState} after
 * @returns {'started'|'updated'|'current'|'failed'|null}
 */
export function turnOf(before, after) {
 if (!before) return null;
 if (!running(before.state) && running(after.state)) return 'started';
 // An automatic update records no running state, only how it ended (scripts/get.sh): an outcome recorded after the one
 // the page last read is a turn too.
 const ended = after.state === 'updated' || after.state === 'current' || after.state === 'failed';
 if (ended && (running(before.state) || before.changedAt !== after.changedAt)) return after.state;
 return null;
}
