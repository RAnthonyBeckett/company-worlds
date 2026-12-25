<!-- name -->
# Company Worlds: hosting guide

*Everything has an owner*
<!-- /name -->

**Version 0.1a, the first alpha.** It is playable and unfinished. There is no sound yet, a few picture slots still show cards, and it has not been tested by a group of people over a long time.

This is a strategy game played in a web browser. One person runs the universe on their computer. Everybody else joins with a browser and installs nothing.

## Start it

1. Install Node.js, version 24 or newer, from nodejs.org. Nothing else is needed.
2. Double-click `START_GAME.cmd`. On Mac or Linux, open a terminal in this folder and type `npm start`.
3. A window opens and shows two addresses and a host key. Leave that window open.
4. Open the Play address in your browser and choose "I am new here".

The first start makes a new universe. Later starts carry on with the same one. To stop, press Ctrl+C in the window. The universe is saved as it goes.

## Let other people in

As it comes, only your own computer can reach the game. To let people on your home network join:

1. Stop the game.
2. Make a file called `settings.local.json` in this folder containing `{ "bind": "0.0.0.0" }`.
3. Start the game. If Windows asks about the firewall, allow private networks only.
4. Find your computer's address: open a Command Prompt, type `ipconfig`, and look for "IPv4 Address". It looks like 192.168.1.20.
5. Give people that address with the port on the end, for example `http://192.168.1.20:8090`.

For friends outside your home, put both computers on a private network program that you already trust, and give them your address on it. Do not open the port on your router: the game uses plain web traffic, so passwords would cross the internet unprotected.

## How long a universe lasts

This part is for you, the host. The game does not tell players.

A universe has an endgame. A company that climbs far enough can build a sphere around its star, and going from a first colony to a finished sphere takes about one real year. Good teamwork makes it faster and trouble makes it slower: at the very fastest about six months. So plan to keep the computer available for that long, and keep your backups. After somebody finishes, the universe carries on.

Players find the project for themselves, when their company's system reaches tier 7 or when they take a job on somebody else's. It is one part of the game, and nobody needs it to reach the top level or finish their career. Whether you mention it is up to you.

The Host panel, under Host notes, lists every company that is working towards it, with the date its current step ends and the date the whole project should finish at the present pace.

## Look after it

Open the Host panel address and paste in the host key. The key is new at every start. There you can pause, back up, restore, remove a player, change any rule number, start a new universe, and see which art slots are filled.

A backup is made every day in the `saves` folder. If the computer was off, unfinished jobs catch up at the next start.

## Settings

Put changes in `settings.local.json`. They win over `settings.json`.

| Setting | What it does |
|---|---|
| `port` | The number after the colon in the address |
| `bind` | `127.0.0.1` for this computer only, `0.0.0.0` for your network |
| `title`, `tagline` in `data/game.json` | The game's own name, used everywhere |
| `universe_name`, `size`, `expected_players` | Used when a new universe is made |
| `backup_every_hours`, `backups_kept` | How often, and how many are kept |

## Add pictures, clips and sound

Every empty space shows a card with the file name, folder, size and length it needs. Put a file with that name in that folder and refresh the page. The whole list is in `art/SHOT_LIST.md`, written at each start. If your art needs credits, put them in `art/CREDITS.txt`, one per line.

## If something goes wrong

- "Port 8090 is already in use": the game may already be running in another window. If not, set another `port`.
- Nobody else can connect: check `bind`, the firewall, and that everyone is on the same network.
- To go back in time: Host panel, Universe, Backups, Restore.

## For developers

`npm test` runs every check. Rules and tables are in `data`, the host program in `src`, the browser page in `web`. Choices made during the build are in `DECISIONS.md`. The code is under the Apache License 2.0 (`LICENSE`).

## Credits and rights

The Apache License covers the code only. The pictures and clips in `art` have their own terms: see `CREDITS.md`.

We have taken steps to make sure the old film footage is in the public domain in the United States. If you hold the copyright to any of it, please [open an issue](https://github.com/RAnthonyBeckett/company-worlds/issues) and it will be removed.
