
// The engine contract (ADR 0009): everything gtmworks asks of the agent engine that runs a conversation, and nothing
// more. A Run is read by its id; a conversation's session is read and marked; an Agent's profile is created, read,
// provided and removed, with its Providers and the keys, apps and models it sees; and the engine transcribes, reads a
// profile's dictation and gives an Agent's Screen. Only a driver talks to its engine; Hermes is the first driver
// (the Engine driver, lib/engine/), and later drivers (Codex, Claude Code) speak this same contract.
//
// A Run is started by gtmworks itself, not through this contract (#1916): `startRun` and `startSessionRun`
// (lib/engine/runs.mjs) start one for a Plan card's mention of an Agent on a session, and for a Bot Chat turn, under
// the same idempotency key, so a retry never starts a second one, and a start whose answer was lost is asked again as
// that same one (`retry`).
//
// A Run's state is one of: running, completed (with the reply), failed, stopped, lost (the engine no longer knows the
// run), unreachable (the engine could not be asked; the run may still finish). A failed run says when it failed because
// the engine has no model provider to answer with (`noModel`, #422) or could not reach its model for a cause a retry
// cannot fix (`modelRefused`: no credit, a refused key or sign-in, or a model the provider does not have, #457), so its
// person is told what to fix rather than to send again. A Run whose every account ran out (`access`, #622) carries when
// the usage resets (`resetsAt`, an ISO time) when the engine names it (#642). Usage is the input and output tokens the engine reported, or
// null when it reported none (unknown, never zero).
//
// A running run may wait on its person (#138, #163): it then carries the question it asks (`question`: an opaque id, the
// text, the choices as plain texts, none for an open-ended question, and whether several may be picked) or the request
// to act it waits on (`permission`: an opaque id, the engine's description and command, either possibly blank, and the
// choices it takes). A request that offers always also says what an always answer keeps (`allows`, #166) when the
// request names it. A waiting run is running, never ended. Since #1511 no private Conversation's turn is a Run, so
// gtmworks answers neither through this contract; the engine's own time limit ends the wait.
//
// An Agent's standing permissions (#166) are what its own profile may do without asking again: every action a person
// answered with always, one entry each, as the engine keeps it. They are read (found, refused, unreachable, failed) and
// one is revoked (revoked once read back without it, gone when it was not there, or refused, unreachable, failed); a
// revoked entry asks again at the next such action, with no restart. gtmworks keeps no copy of the list.
//
// A conversation's session (#346) is read as its turns, oldest first: each person's message starts one, at the time
// the engine stamped on it, with the tool calls the engine made in it in order (the tool's name, the engine's preview
// of the call or none, and started, done or failed) and its length in whole seconds on the engine's clock. Reading is
// found, missing (the engine keeps no such session for the profile), refused or unreachable. gtmworks keeps none of it.
//
// A conversation's session is marked archived while its Conversation is, and unmarked when it is restored (#674): marked,
// missing (the engine keeps no such session for the profile, so there is nothing to mark), refused or unreachable. The
// mark changes nothing else of the session, and nothing of the Agent's memory. gtmworks keeps the Conversation's own
// archive itself; the engine's mark follows it whenever the engine answers.
//
// An engine also creates and reads an Agent (name, instructions, model) with the same error shape: outcomes are values,
// never thrown. Creating is one of: created (with the Agent), exists (the name is taken; the Agent there is left as
// it was), refused (the key), unreachable, failed. Reading is found (with the Agent), missing, refused or unreachable.
// A found Agent is ready when a Run can start for it, and carries the Engine's name for it, its About and its title
// (displayName, description, descriptionAuto, botTitle) as the profile holds them (#161).
//
// An Agent Lead makes gets a profile of its own under a name reserved for it (ADR 0016), so providing one finishes a
// profile already there under that name rather than leaving it held. Providing is one of: provided (its instructions are
// its soul, its start folder is written once, the managed configuration gives it every Agent's tools, and the engine has
// a model this profile can answer with), noModel (made, but it cannot answer), failed (a step failed), refused (the key),
// unreachable. Removing an Agent's profile
// is one of: removed, missing, refused (the key, or a name that is no profile name or is the engine's default, which is
// never sent) or unreachable; gtmworks removes only a profile it made for an Agent that was then never made.
//
// An engine gives the models an Agent's profile may run on (`models`: found, with the profile's own provider and model
// as current, or refused or unreachable, with none). A Run started by gtmworks on a session names no model: it runs on
// the Agent's own (#1095). A completed run names the model that answered it (`served`) and the model it named (`chosen`),
// none when it ran on the Agent's own model (#644): they differ once the engine moved the request to the Company's
// Fallback model.
//
// An engine may also read which model providers a Company's shared space holds a key for (`readKeys`, #299): found, with
// each provider, its label and whether its key is set, never the key itself, or refused, unreachable or failed. gtmworks
// reads it only to settle a key set the engine never answered.
//
// An engine turns one recording into text for an Agent (#160): a base64 audio data URL and its MIME type in, and the
// transcript out. It is transcribed on the Agent's own profile, in the language the profile listens in (`dictation`:
// found with that language, or refused, unreachable or failed). An empty transcript is silence, not an error.
// `unavailable` is the engine saying it has no speech-to-text provider to use. The recording is stored nowhere and
// logged nowhere: the driver returns its words only.
//
// An Agent's profile has a Screen (#712, ADR 0018): a desktop and a browser in its Company's work sandbox, which the
// Agent wakes by itself when it needs it and the engine puts to sleep when idle. It is read (`screen`) as found, with its
// state (none where the engine offers no Screen for the profile, asleep, awake), who controls it (the Agent, or a person)
// and why a start would be refused (`missing`: the sandbox lacks what the desktop needs), or as missing (no such
// profile) or unreachable. Waking it (`wakeScreen`) is awake, with that state, or notStarted with why (missing, or failed:
// it did not come up, as when another profile's Screen holds the sandbox's one display), missing or unreachable; waking
// is no state of the engine's, only a start in flight. One picture (`screenPicture`) is found (its image type and
// bytes), asleep (no picture while it sleeps), withheld (while a person controls it, since it may show what they type),
// failed (the engine sent something that is no picture), missing or unreachable. The engine's address, its words and
// its key never leave the driver; a picture reaches a browser only through gtmworks (ADR 0011).
//
// A person watches and takes control of a Screen through a viewer (`screenViewer`, #713): open while its large view is
// open, or asleep (no Screen running to watch), missing or unreachable. The viewer reads who controls the Screen as it
// sees it (`control`: the Agent, this viewer, another viewer, or gone when the engine stopped answering), takes control
// for itself (`take`: taken, or held while another viewer has it, which the engine itself would let it steal), gives it
// back (`giveBack`; with `force`, control another viewer left behind), opens the live stream (`stream`: an open
// WebSocket of raw RFB on a single-use ticket, whose keyboard and pointer input the engine lets through only while this
// viewer holds control), and closes (`close`), giving back what it holds. The stream reaches a browser only through
// gtmworks (ADR 0011, ADR 0029).



// How a run's state ends, before its cause is read (endOf); null while it may still finish. A completed run with a
// blank reply failed.
/** @param {{state:string,reply:string|null}} run */
function outcomeOf({state,reply}) {
 // A turn lost in an Engine restart (#1407) is paused, not ended: it ends once it is discarded.
 if(state==='running'||state==='paused'||state==='unreachable') return null;
 if(state==='lost'||state==='stopped') return state;
 return state==='completed'&&reply?.replaceAll('\u0000','').trim()?'completed':'failed';
}

// The same end, with a failure a retry cannot fix kept apart by its cause: no model provider at all (no_model, #422),
// or a model call refused for no credit, a refused key or sign-in, or a model the provider does not have (no_credit,
// key_refused, model_missing, #457). A Conversation, a handover and a Card note each say what to fix, rather
// than that the reply failed (#428, #530).
const refusedEnds={credit:'no_credit',key:'key_refused',model:'model_missing',access:'no_access'};
/** @param {{state:string,reply:string|null,noModel?:boolean,modelRefused?:'credit'|'key'|'model'|'access'}} run */
export function endOf(run) {
 const ended=outcomeOf(run);
 if(ended!=='failed') return ended;
 if(run.noModel) return 'no_model';
 return run.modelRefused?refusedEnds[run.modelRefused]??'failed':'failed';
}
