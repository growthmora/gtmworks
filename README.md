# gtmworks

Open-source, self-hosted marketing operating system where the people who run one or many companies work with AI agents on monthly strategy, content calendar, captions, designs, publishing, metrics and comments, each company kept apart from the others. Hermes, the open-source agent runtime, ships inside. Read [GLOSSARY.md](GLOSSARY.md) for the product's words, [PRODUCT.md](PRODUCT.md) for who it is for and what it does, and [docs/README.md](docs/README.md) for every document.

![The Lead Agent's team chat, then a card added on the Plan board](docs/images/lead-asks-board.webp)

## What you can do

- **Talk to your team's Agents** in a team chat and follow their work. <img src="docs/images/team-chat-1440.webp" width="420" alt="Team chat">
- **Plan campaigns on the Plan board**, with lists, cards and routines. <img src="docs/images/plan-board-1440.webp" width="420" alt="Plan board">
- **Follow the Agents' work on the Kanban board** and open a card to read its runs. <img src="docs/images/kanban-card-1440.webp" width="420" alt="A Kanban card">
- **Read the numbers** and what needs your attention on Numbers. <img src="docs/images/numbers-1440.webp" width="420" alt="Numbers">
- **Write in Arabic or in English.** The interface is in English, and what people and Agents write is shown in its own direction, Arabic from right to left.

## Install

On a Linux server with Docker, run:

```sh
curl -fsSL https://raw.githubusercontent.com/growthmora/gtmworks/main/scripts/get.sh | sh
```

The full guide — options, server sizes, Companies, updates, backup, restore and releases — is in [docs/install.md](docs/install.md).

## How it works

- **Your team** signs in and runs each Company, as Administrator, Manager, Contributor or Viewer.
- **Your Agents** run inside Hermes, which the install includes: every Company gets its own Engine and work sandbox, so its Agents, memory and sign-ins stay apart from every other Company's.
- **Your server** runs it all in Docker on your own Linux machine, bound to `127.0.0.1:3000` or behind your HTTPS proxy.

## Contributing

New here? Start with [CONTRIBUTING.md](CONTRIBUTING.md). Pick up an issue labelled [`good first issue`](https://github.com/growthmora/gtmworks/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) or [`help wanted`](https://github.com/growthmora/gtmworks/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22), and comment that you are taking it.

To run gtmworks locally for development, run `npm ci` then `npm run dev`, which starts a local database and the web app in containers; [CONTRIBUTING.md](CONTRIBUTING.md#run-it-and-check-it) lists the checks. A full install from source is in [docs/install.md](docs/install.md#from-source). Where the product is going is in [ROADMAP.md](ROADMAP.md).

## Licence

gtmworks is released under the MIT License. See [LICENSE](LICENSE).
