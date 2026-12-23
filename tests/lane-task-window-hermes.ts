import { fakeHermes } from './fake-hermes.mjs';
import { hermesHostOf } from './lane.mjs';
import { installTaskWindowFake, withTaskWindow } from './task-window-fake.mjs';

// The Task window's fake Engine (#2158): the shared fake at the address the lane's app is given, with the Engine routes
// the window calls that the shared fake does not have. Kept apart from tests/lane-hermes.ts so changing it does not make
// Playwright's --only-changed repeat every spec that imports the shared fake.
export async function laneTaskWindowHermes():Promise<Awaited<ReturnType<typeof fakeHermes>>> {
 installTaskWindowFake();
 return withTaskWindow(await fakeHermes({ host: hermesHostOf(), port: 8642, managementPort: 9119, webhookPort: 8644 }));
}
