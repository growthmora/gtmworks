# The Plan board's map

A Plan board's Map (#1389) is a board feature a board's Admin turns on in **Board features**. With it on, a card has a
location, set by searching for a place or pressing it on a map; the location shows on the card's front, and the board's
**Map** view shows every card with one as a pin, where a card can also be added. Nothing needs a key: by default the map
is OpenStreetMap's.

## What the install uses, and its limits

- **Tiles**: OpenStreetMap's standard tiles, `https://tile.openstreetmap.org/{z}/{x}/{y}.png`, drawn by each person's
  browser, with "© OpenStreetMap contributors" linked to OpenStreetMap's copyright page on every map, as its
  [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) asks. That policy is for light use: the
  browser loads only the tiles on screen and a ring around them, caches them as the server says, and never prefetches.
  An install with heavy map use names its own tile server (below).
- **Place search**: OpenStreetMap's Nominatim, `https://nominatim.openstreetmap.org`. Only gtmworks's web server asks
  it (`lib/plan-board-map.mjs`), never a browser and never the Plan board Add-on, as its
  [usage policy](https://operations.osmfoundation.org/policies/nominatim/) asks: at most one request a second from the
  install's web server (one process, as `docker-compose.install.yml` runs it), gtmworks named in its User-Agent, a search only when a person presses Enter or Search (no search as they
  type), and each answer kept a day so the same search is not asked again. A search past that rate waits its turn; when
  twenty already wait, the person is told the search is busy.
- **Satellite**: OpenStreetMap has none, so the Map offers street tiles alone until the install names a satellite layer.

## Changing the addresses

Each is optional, in `.env.install` on the install's server:

```
# Another tile server (its address with {z}, {x} and {y}), and the attribution its terms ask for (both are needed:
# without the attribution, OpenStreetMap's own tiles are drawn).
PLAN_BOARD_MAP_TILES=https://tiles.example.com/{z}/{x}/{y}.png
PLAN_BOARD_MAP_ATTRIBUTION=© Example Tiles, © OpenStreetMap contributors
# A satellite layer, offered beside the street one, and its attribution (both are needed).
PLAN_BOARD_MAP_SATELLITE=https://imagery.example.com/{z}/{y}/{x}.jpg
PLAN_BOARD_MAP_SATELLITE_ATTRIBUTION=Imagery © Example
# Another place search that answers as Nominatim does, or `off` for none (the Location popover then offers the map alone).
PLAN_BOARD_MAP_SEARCH=https://nominatim.example.com
```

Then start the web app again so it reads them, with both Compose files so it stays on each Company's Engine network (docs/install.md):

```
docker compose --env-file .env.install -f docker-compose.install.yml -f docker-compose.engines.yml up -d web
```

Every address is https. A tile server that needs a key in its address puts the key in every person's browser, so prefer
one that needs none or limits its key to the install's address. A location already set keeps its point and name
whichever map draws it.
