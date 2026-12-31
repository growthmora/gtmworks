# The Desktop program

gtmworks in a window of its own, for one install or several ([ADR 0115](../docs/adr/0115-the-screens-run-on-the-persons-device-as-one-app-over-the-api.md),
#5782). It is an Electron program that opens each install's own address in a view with a storage of its own, so a sign-in, a
draft and a cache are never shared, and it holds no gtmworks screen. The app's image does not carry this folder.

| File | What it holds |
|---|---|
| `src/main.mjs` | the window, the views, the menu, adding and removing an install |
| `src/guard.mjs` | what a page may do: links, windows, permissions, downloads, the text menu |
| `src/address.mjs`, `src/ask-install.mjs` | an address as typed, and `GET /api/device/v1/install`, which the install answers from `lib/device-contract.mjs` |
| `src/store.mjs` | the list of installs and the window's place, in the program's own folder |
| `src/frame/` | the program's own page: the strip, and what it says in an install's place, on the tokens of `app/tokens.css` |
| `src/words.en.json`, `src/tokens.mjs` | every word the program says, and gtmworks's own colours and sizes |

The contract with an install gains fields and never loses one, because a program and an install are each on a release of their own.
The cookie that chooses the Device app is set once, when an install is added: the switch in Settings is the person's after that.

A page may show a notification once the person allowed it, but no push service reaches an Electron program, so the notifications an
install sends through one (Settings › Your account) do not arrive here. #5797 gives the program its own.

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
artifact `gtmworks-windows-installer`. It is not signed, so Windows warns before it opens.
