import type { laneHermes } from './lane-hermes';

type Fake = Awaited<ReturnType<typeof laneHermes>>;

/** A gate a test opens once: `wait` settles when `release()` is first called, and later calls change nothing. */
export function gate() {
  let open = () => {};
  const wait = new Promise<void>(resolve => { open = resolve; });
  return { wait, release: () => open() };
}

/** Holds every request to the fake Engine's management listener that `match` names until `release()`, as a busy Engine
 * holds its answers (#791); `held()` counts the requests held. `release()` lets each held request answer and stops holding,
 * so a test calls it in a `finally`: a failed test never leaves the next one's reads held (#2939). Specs built this gate
 * by hand, and a copy could forget the release on a failure or count the held reads differently (review of #3016). */
export function holdManaged(fake: Fake, match: (method: string, path: string) => boolean = () => true) {
  const { wait, release } = gate();
  let held = 0;
  const hold = (method: string, path: string) => { if (!match(method, path)) return null; held++; return wait; };
  fake.settings.managedDelay = hold;
  return {
    held: () => held,
    release: () => { if (fake.settings.managedDelay === hold) fake.settings.managedDelay = null; release(); },
  };
}
