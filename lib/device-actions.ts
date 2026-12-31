import 'server-only';
import * as actions from './device-actions/areas';

type Act<Name extends string>=()=>Promise<{[name in Name]:(...given:never[])=>Promise<unknown>}>;
const named=<Name extends string>(actions:{[name in Name]:Act<name>})=>actions;

/** The server actions the Device app may call, each by its own name at `POST /api/actions/<name>` (#5783, ADR 0115): the
 * function the server's pages call, loaded once it is asked for. A name that is not here is "not found";
 * those left to their screens are in tests/server-drawn.json, which only shrinks (#5794). Who may run one is
 * its own line in `actionPermissions` (lib/route-permissions.mjs), which each asks first. Each is one line of its area's file in
 * lib/device-actions/, the area named as in lib/route-permissions/, so two tickets on different areas never edit one file (#5848). */
export const deviceActions=named({...actions});

/** The actions on the list whose last argument is a form: its fields come as pairs. */
export const formActions:ReadonlySet<string>=new Set<keyof typeof deviceActions>(['chooseWorkMode']);
