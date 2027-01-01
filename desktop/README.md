# The Desktop program

gtmworks in a window of its own, for one install or several ([ADR 0115](../docs/adr/0115-the-screens-run-on-the-persons-device-as-one-app-over-the-api.md),
#5782). It is an Electron program that opens each install's own address in a view with a storage of its own, so a sign-in, a
draft and a cache are never shared, and it holds no gtmworks screen. The app's image does not carry this folder.

| File | What it holds |
|---|---|
| `src/main.mjs` | the window, the views, the menu, adding and removing an install |
| `src/guard.mjs` | what a page may do: links, windows, permissions, downloads, the text menu |
| `src/address.mjs`, `src/ask-install.mjs` | an address as typed, and `GET /api/device/v1/install`, which the install answers from `lib/device-contract.mjs` |
| `src/ask-waiting.mjs`, `src/waiting.mjs` | what waits on the person in each install, `GET /api/device/v1/waiting` (`lib/waiting-everywhere.ts`), and the count and the list made of it (#5797) |
| `src/updates.mjs`, `src/release.mjs` | looking for a newer program, fetching and checking it, and putting it in (#5798) |
| `src/store.mjs` | the list of installs and the window's place, in the program's own folder |
| `src/frame/` | the program's own page: the strip, and what it says in an install's place, on the tokens of `app/tokens.css` |
| `src/words.en.json`, `src/tokens.mjs` | every word the program says, and gtmworks's own colours and sizes |

The contract with an install gains fields and never loses one, because a program and an install are each on a release of their own.
An install raises its number (`lib/device-contract.mjs`) only when an older program cannot work with it, and the program raises
`contractKnown` (`src/address.mjs`) with it: an older program then says so in that install's place and offers its update.
The cookie that chooses the Device app is set once, when an install is added: the switch in Settings is the person's after that.
An install added before #5922 holds it under a name no install read, and is given the right one the next time the program starts.

A page may show a notification once the person allowed it, but no push service reaches an Electron program, so the notifications an
install sends through one (Settings › Your account) do not arrive here. The program has its own: it asks every install what waits
each minute, and tells the computer of a new thing by who asks and where, never what, for the installs where **Installs › Notify me
of what waits** is on.

## Start it

```sh
npm ci                       # the repository's own packages: TypeScript and Playwright
npm ci --prefix desktop
npm start --prefix desktop
```

An install on this computer may be HTTP (`localhost:3000`, after `npm run cloud:up`); any other must be HTTPS.

## Test it

```sh
npm run typecheck --prefix desktop
npm run test:desktop -- --project stand-in     # needs nothing else
```

`--project installs` starts two whole installs, lanes 0 and 1 of the browser suite, from a build that is there:

```sh
GTMWORKS_LANE_GATEWAY=true bash scripts/local-db.sh
LANE=1 GTMWORKS_LANE_GATEWAY=true bash scripts/local-db.sh
bash scripts/web.sh build
npm run test:desktop -- --project installs
```

Where there is no display, put `xvfb-run -a` before the test's command. `GTMWORKS_DESKTOP_PICTURES=<folder>` keeps pictures of the window.

## The Windows installer

`npm run installer --prefix desktop` writes it to `desktop/dist/`, on Windows. The `Desktop program` workflow
(`.github/workflows/desktop.yml`) builds it on a pull request that changes this folder, and by hand, and keeps it as the
artifact `gtmworks-windows-installer`. It is not signed, so Windows warns before it opens (`docs/install.md`, "The Desktop program").

A release carries the installer under the release's own version when this folder changed since the last one that did
(`.github/workflows/release.yml`, `desktop-source` and `desktop-installer`), beside `gtmworks-desktop.json`, which
`scripts/desktop-release.mjs` writes: the version, size and SHA-512 of the installer, and the git tree of this folder.

An installed program lists the releases, takes the newest that carries that file, and runs its installer at the next start.
One started from source, or not on Windows, looks nowhere. `GTMWORKS_DESKTOP_UPDATES=http://127.0.0.1:<port>` makes it look at a
stand-in on this computer, and at nothing else, which is how `tests/updates.spec.ts` tests it.
