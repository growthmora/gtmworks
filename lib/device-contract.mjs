import { appUrl } from './app-origin.mjs';
import { deviceCookie } from './device-screens.mjs';
import { installedVersion } from './updates.mjs';

// What an install tells the Desktop program (ADR 0115, #5782): small, with a version, and gaining fields without ever losing
// one, since a program and an install are each on a release of their own. The program's side is desktop/src/address.mjs.
// The number goes up only when a program from before cannot work with the install: that program then says so in the install's
// place and offers its own update (#5798). A new field or a new question leaves it as it is.
const contract = 1;

/** The cookie by which a device chooses the Device app; the program sets it when an install is added. */
export const deviceAppCookie = { name: deviceCookie, value: 'on' };

/**
 * What anyone may read of an install: what to call it, its release and the contract's version. Its name is the host people
 * open it at, which whoever asks already has; a Company's name is its Members' to see.
 */
export const installAnswer = (env = process.env) => ({
 name: appUrl('/', env).host,
 release: installedVersion(env.GTMWORKS_VERSION).name || 'source',
 contract,
});
