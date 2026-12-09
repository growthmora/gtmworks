# The Plan board's photo library

A Plan board's background or a Plan card's cover can be a colour, an image someone uploads, or a photo from a photo
library (#1382, #1775). The photo library is Unsplash's API, reached with **the install owner's own access key**. It is
an install-wide setting of the install owner, off until set: until the key is there, the Background panel and a card's
Cover popover offer colours and uploads alone, and no Photos section is shown.

## 1. Get an access key

1. Sign in at [Unsplash Developers](https://unsplash.com/developers) and create an application ("New Application").
2. Accept Unsplash's API terms and guidelines. gtmworks follows them: photos are shown from Unsplash's own address, each
   one names its photographer and Unsplash with links back, and a photo chosen for a board is reported to Unsplash as
   used.
3. Copy the application's **Access Key**. The Secret Key is not used.

A new application starts in Unsplash's demo mode, with a small number of requests an hour; apply for production from the
application's page when the install needs more.

## 2. Give the install its key

On the install's server, in the install directory, add to `.env.install`:

```
PLAN_BOARD_PHOTOS_KEY=<Access Key>
```

Then start the web app again so it reads it:

```
docker compose --env-file .env.install -f docker-compose.install.yml up -d web
```

Only gtmworks's web server reads the key, on the server (`lib/plan-board-photos.mjs`). It answers the photo search and
reads a chosen photo from Unsplash itself, so the key never reaches the Plan board Add-on, a browser, a log or the
database, and no screen shows it again. To change it, replace the line and start the web app again; to turn the photo
library off, remove the line and start the web app again (boards that already show a library photo keep it).

## 3. Use it

A Member of a board opens the board menu, **Change background**, and searches **Photos**. The photo chosen is the board's
background for everyone on it, with "Photo by <name> on Unsplash" at the foot of the board. A Plan card's **Cover**
popover offers the same **Photos**: the photo chosen is the card's cover for everyone on the board, and the open card
shows the same credit on it.
