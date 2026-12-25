# Progress

| Step | State |
|---|---|
| 1 Data, host clock, map, save and restore | passes (`tests/step01_universe.test.ts`) |
| 2 Captain loop: map, port, ship, jobs, web server, HUD | passes (`tests/step02_captain.test.ts`) |
| 3 Governor loop: planet, people, industry, tier steps | passes (`tests/step03_governor.test.ts`) |
| 4 Station loop: modules, docking control, lanes, caretaker, buoys | passes (`tests/step04_station.test.ts`). Firing on ships arrives with step 6 |
| 5 Companies: codes, ranks, take-back, absence, treaties | passes (`tests/step05_company.test.ts`, one test per row of 4.2) |
| 6 Combat, sieges, heat, help, wrath, escape pod | passes (`tests/step06_combat.test.ts`) |
| 7 Missions, events, contracts | passes (`tests/step07_missions.test.ts`) |
| 8 Casino, lounge, bar, comms, meeting rooms | passes (`tests/step08_casino.test.ts`) |
| 9 Sphere, modifiers, paid attack, win | passes (`tests/step09_sphere.test.ts`): day 370 with no modifiers, 182.5 at the fastest |
| 10 Clip slots, skins, sound, news, help, credits | passes (`tests/step10_art.test.ts`), with small generated files. 77 of 79 clips and the ship, station and planet pictures are in place; the rest show cards |
| 11 Host guide and joining | guide and `START_GAME.cmd` written; started from a clean copy and joined from five separate browser profiles on this machine. NOT done: a second person on another computer using only the guide |
| Design change of 2026-12-24: careers without a sphere or company, sphere missions, hidden Dyson screen, the year told to hosts only | passes (`tests/step12_careers.test.ts`, `tests/step13_sphere_jobs.test.ts`). One player of each role finishes all ten chapters in the smallest universe. The tests hand over goods and hulls to save time, so how long a chapter takes a real player is not measured. Join pages, missions, Dyson screen and host notes looked at in a browser; sphere missions not played by hand |

Run everything: `npm test`. Start it: `START_GAME.cmd` or `npm start`.
