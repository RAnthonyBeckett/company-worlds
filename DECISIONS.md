# Decisions made while building

Small gaps in the spec, how they were filled, and where to change them. These are the builder's choices, not fixed design rulings.

## Filled gaps
- Time stands still for the universe while the host has it paused. While the host program is merely closed, time keeps running and catches up at the next start.
- A finished job that hits a fault is set aside and listed in the host panel, so one bad row can never stop the clock.
- Hidden points sit in a ring outside known space. Their lanes are never sent to a browser.
- A company has one lead officer (its founder). Only the lead can remove or lower another officer. If the lead is silent for a month, it passes to the longest-serving active officer, or member if there is none.
- A world somebody founded, that the company later took over and handed to someone else, counts as "given by the company" for that new person. The world's permanent origin field still never changes.
- When the last member leaves, the company closes: the treasury goes to that person and its holdings open to new players.
- Starting again after losing a planet or station gives no second starting grant.
- A company can build its own small station at a deep-space stop it holds (600 materials from a ship's hold), then hand it out by code.
- Founding a company costs 1,000 credits, and officers may set a share of members' trade profit, up to 25%.
- A fight round ends early when everybody still in it has given orders. Otherwise it runs the full 60 seconds.
- Level in a fight is the ship's level, not the captain's. Reinforcements compare ship levels too.
- Ships between jumps cannot be attacked; ships that have stopped can. Ships docked at Republic or independent ports are safe.
- A lost ship: the winner may recover half the cargo, and about a third of the fitted gear changes hands. The rest is gone.
- A captured world goes to the lead attacker's company, so a captain without a company cannot capture.
- If the winner of a siege does not choose a result within an hour, the result picked at the start is used, or a sack if that one is not allowed.
- NPC raiders attack a world or station about once in 50 days, never during starter protection. A world that left the Republic is attacked about three times as often for 60 days.
- Shields come back at 5% an hour once an attack ends.
- Mission chapters 1 to 10 open at that level, and finishing one opens the next. Two commander chapters (the dispute and the raid) are set off by the game itself so nobody waits on luck.
- Event cards that nobody answers take the choice marked `default` in `data/events.json`.
- NPC ships are kept in fixed shares, so even a small universe always has traders, patrols and somebody wanted.
- Contract payment is held when it is posted. It comes back if nobody finishes. Megacorps keep at least six contracts on the board.
- The tutorial pays 500 credits at the end, and can be skipped or replayed.
- The casino and lounge open to everybody at level 2, from anywhere (`min_level` in `data/casino.json`). A casino door on a port, station or tier 5 world still lets a level 1 player in, and draws ships.
- Casino games: roulette (one zero), craps, baccarat and six-deck blackjack. Stakes run from 10 credits to 500 times your level. Blackjack has no insurance bet, and players at one table each play their own hand against the dealer.
- The million-bet check uses the steadier bets of each game. Long shots, such as one number at roulette, swing too much for a million bets to settle within half a point, so every bet is also worked out exactly.
- With friends at a table, a round starts when everybody with a bet is ready, or 20 seconds after the first one is.
- Meeting rooms are joined by comms link, so people do not have to fly to them. A deal signed there can move money, set a truce of up to 30 days, or both.
- Crew hired at the bar serve seven days, one at a time, ships only.
- Joint works (tiers 7 and 8) and the sphere belong to one system: the one where the company holds a main station above its own world.
- A company can build that station from a captain's hold (600 materials), so a company founded by a governor is never stuck without one.
- Tier 9 is reached after sphere stage 3, tier 10 after stage 5.
- "80% ready" for the paid attack is 70% joint works, and 10% each for the station, the assembly module and the three seats being active.
- The incoming fleet has strength 40 plus 25 for each stage. Members' and treaty friends' ships in the system, the station and the worlds there count against it, with 15% luck either way. The Dyson screen shows both numbers.
- If the fleet wins, the step loses a quarter of its materials and a quarter of the time already worked. Money pooled for an attack that can no longer happen is returned.
- Simulated reference company: finished on day 370 with no modifiers. The fastest possible with everything maxed is 182.5 days.
- After a win: higher fee limits, more megacorp offers, three times the raids.
- New colonies start in systems without a port where possible, because only one station fits in a system.
- An art pack can carry its own credits in `art/CREDITS.txt`; they appear on the Credits page. Credits in `data/clips.json` show only for slots that are filled.
- Rankings count trade profit, things built and successful raids. They show names, never locations.
- Host access beyond this computer is off by default (`bind` 127.0.0.1). The guide tells hosts not to open a router port, because the game uses plain web traffic.
- (2026-12-24, design change) Chapter 7 for captains and pirates asks for any other ship on your side: company, a friend, or help that answered a call. It used to need a company, and no chapter may.
- Chapter counts by map size are in `data/missions.json` under `scale`. In a small universe: 6 danger runs, 3 standing orders, 2 places paying, 2 content worlds, 120 dockings in thirty days. Elsewhere the full counts: 10, 5, 6, 3 and 200. A small universe has only three worlds that can pay, and saw 196 to 319 dockings a month in test runs.
- "Without a miss" for standing orders: a finished order still counts for seven days, so there is time to sign the next. Breaking one starts the month again. The board always keeps at least two standing orders open that ask for no trust.
- "Danger points" are points with a fight or raid in the last seven days. If there are too few nearby, the game reports raiders near some. A run counts when at least a quarter of a hold is carried through one and then sold.
- "Content" means morale of 55 or more and unrest of 35 or less. "Above your level" caps at 10, where an equal counts.
- The bigger rival, the raids and the trouble spots come by themselves on a timer (`start` in `data/missions.json`), so nobody waits on luck. The rival only comes while the captain is playing.
- "Every world worth settling in your home system" stops at the number of worlds your level allows, and needs at least two. A governor holds 2 worlds at level 7, 3 at 9 and 4 at 10. If nothing is free at home, the nearest open worlds within five jumps can be settled instead, because many small systems have only one.
- Found while testing: some systems had too few moons and belts for governor chapters 3 and 5. Settling a world now charts an extra belt or two when that is so (`least_bodies` in `data/rules.json`).
- Sphere missions sit in `data/missions.json` with a `sphere` part. They take no room from side missions, come back a day after being turned down or failed, and end with their stage. A failed one costs a quarter day to a day, or 1 to 2% of the step's materials. Only a job somebody accepted can fail.
- Outside captains supply 2,000 to 5,000 units, outside governors run hand orders, outside commanders dock the extra traffic. Outside pirates are offered both sides at once.
- Nobody outside is offered getting-ready work, because the project is not public news yet.
- The climb from tier 6 to 7 is started on the Company screen, since the Dyson screen is still hidden then. The Sphere Assembly module is hidden with it.
- Paying for an attack is also a button on the Rankings tab, so it still works for people who cannot see the Dyson screen.
- An outsider who has taken sphere work keeps the Dyson screen afterwards.
- The pace of a year assumes a company turns out what the reference table in 6.3 says. Whether real players reach that has not been tested.
- The game's name and tagline live in `data/game.json` only. The top of README.md is rewritten from it at start.

## The governor's start
- A colony starts in seconds and stretches out. The first farm takes half a minute, jobs take about an hour by the end of the first day, and the top tier takes about twelve days. A building's time and cost grow with the planet's tier, and its time also with how many there are: `planet.build` in `data/rules.json`, first times and costs in `data/buildings.json`, tier steps in `data/tiers.json`.
- Worlds dig four times what they did, so the faster climb is fed by the world itself. Food grows at the old rate, so food is still worth carrying.
- The first governor of a young world lands with 2,600 finished material. A world gives it once, however often it changes hands. A caretaker crew does not get it.
- Crews are set to dig what a new colony needs on that kind of ground. "Dig for what we are short of" does the same sum again for the next tier and the queue.
- Doing something for the first time pays experience and money once, outside the daily limit (`data/firsts.json`). Only governors have such a list. This is what keeps level gates from becoming the new wait; experience for the other roles is as it was.
- Survey parties can go out from the first minute. Each trip in a day takes longer than the last, up to three quarters of an hour. Probes still open at tier 3, which now comes on the first day.
- "Feed everybody for a week" is a side mission now. The first chapter for governors is three different buildings.
- A tier step takes part of what the factories make by itself; the rest goes in with "Put in what we have", which is on Home as well as My Planet. If the time runs out first, one alert says so.
- "Put in what we have" leaves the building queue the materials it still needs.
- A building or a tier that waits for materials starts or finishes as soon as the factories have made them, not at the turn of the hour.
- Three kind orders and three harsh ones (`data/decrees.json`). Harsh ones put a colony ahead in the first week or two and cost health, families, calm and alignment. Kind ones cost money, food and a slow day, and pay later. Neither has a cap, and neither is ahead everywhere after a month.
- An order cannot be given again while it is in force. A holiday also has to wear off first, or calling one every day would be free output.
- Old saves are brought up to date once, when they open (`src/upgrade.ts`). Old colonies get the new pace, a step under way keeps the share of its time already done, material it no longer needs goes back to the store, a tier 1 colony gets the landing material, and some empty worlds become Earth-like when the map has none.
- The planet steps take twelve days instead of 110, so the reference company now finishes on day 346, not 370. The system and sphere steps are unchanged. Most of the difference is spent waiting for the commander to reach level 9, which the sphere needs.

## Station defences by corner (2026-12-24)
- Rob ruled that corners count, that shields and turrets have separate mounts, that there are satellite turrets, that defences work by themselves, and that practice raids are allowed in the two weeks. The rest of this list was chosen for him.
- A gun counts two and a half times at its own corner and half at the others. The four corners average to what the guns add up to, so four turrets, one on each corner, are exactly as strong as before. The numbers are under `corner` in `data/battle.json`.
- The shield counts three times on the side it points at and 1.1 times elsewhere. There is one shield mount, so a new station has one shield. It can be pointed elsewhere at any time, even during an attack.
- Lane works, hangar fighters and satellites at other bodies help at every corner in full, as before. They have `at` set to `lane` or `away`.
- Turrets, shields and scanners beyond the mounts an old station has stay in bays and count as they did before.
- An attacker sees turrets, satellite turrets and where the shield points from orbit, and the attack goes to the weakest corner unless they pick one. The names of the weak corners are shown only after a scan. Mines never show, and are not counted when the weakest corner is worked out.
- Mines take 35% of the first ship's hull when it is the station's equal, more from a smaller ship, less from a bigger one. They can destroy it.
- A satellite turret at the attacked corner is shot away once the shield is down to half, and has to be built again.
- A practice raid sends three ships that add up to the station's level, with the troops of an ordinary raid. It uses the station's present condition, and the real rules on a copy.
- The last three real raids are kept in the station's `raids`, newest first, each with at most 80 log entries. The last practice raid is in `last_drill`.
- Practice raids are a fifth weaker at levels 1 and 2, so a new station with a satellite turret on every corner wins its first one and a bare one still loses (Claude).
- The build picture replaces the tables on the station, planet, ship and yard screens. "Show as a list" brings the tables back (Claude).
- A planet shows one site for each kind of building with a count on it, and one open ring for each kind of ground. A ship shows one mount for each kind of gear (Claude).
- Satellite stations are drawn at the far corners, and the frame grows as more bays are open (Claude).
- A practice raid opens the build picture and plays there, with a "Skip to the end" button. The old building clips no longer play over the picture (Claude).

## The works run on cost
Rob ruled that tiers 7 and 8 and the five sphere stages finish when an enormous bill is delivered, about a year for a strong company, and that sabotage destroys or steals what is there. The rest here was chosen while building it.
- Measured first: one well-run Earth-like world at tier 6 makes about 65,000 finished materials a day, the middle home system has two worlds, and steady captains add about 30,000. The seven bills come to 65 million (`data/tiers.json`). Played through on real worlds, a strong company finishes on day 338, or 363 when it is hit three times, a typical one on day 530, a single world alone on day 827.
- Each stage leans on different goods: alloy for the anchor and the ring, composite for the panels, circuitry for the swarm, fuel for the ignition. No kind of world is good at all of them.
- The yard can place 350,000 a day (`sphere.intake_per_day`). It is there only so that a giant company cannot finish much before six months: five full worlds and endless shipping take 204 days. Nobody else comes near it. Rob, 2026-12-24: "as long as its balanced we can keep it, justified by the size and nearness to the sun." The Dyson screen gives that reason.
- When the last load is in, the crews need one day to put a stage together. That day is when the last raid comes, and if anything burns in it the day starts over once the material is replaced.
- What used to change the clock (members, treaties, debts, raids, lost holdings and the rest) now changes how far a delivery goes, by at most a fifth either way. Planet steps still run on time and are as they were.
- A finished job brings a shipment (captains and pirates) or lowers the bill (governors and commanders) by 0.4% of it, up to a tenth of the bill in one stage. A failed one burns 1 to 3% of what lies at the works. The `fail` part of those rows in `data/missions.json` now only says that failing costs something; the size is `sphere.job_loses`.
- A finished job against the builders takes 2 to 6% of the yard, and up to half of that goes into the thief's hold. A raid won beside the works burns 5%, taking or destroying the main station 25%, the paid fleet 40% (it was a quarter).
- The paid attack is priced at 0.75% of the bill's value instead of 10%, because the bills grew fifteen times. It costs about what it did.
- The time left is worked out from what came in during the last day, for the good that is furthest behind. When something needed is not coming in at all, the screen says there is no end in sight.
- A world that feeds the works digs for what the works need when its governor asks the foremen to sort it out.
- An old save part-way through a timed stage carries on from a share of the new bill halfway between the time it had run and the material it had in, and never with less than was delivered.
- Explosion clips `boom_1` to `boom_3` are cut with clip_cutter's method from Flash Gordon chapter 7, Sky Raiders chapter 1 and Undersea Kingdom chapter 11, all already credited. The cut list is: boom_1 (1.5, fg07 136.95 for 1.7 s); boom_2 (2, sk01 1135.5 for 1.65); boom_3 (1.15, uk11 1145.05 for 1.9, uk11 1148.1 for 1.6, uk11 1152.85 for 1.4, fg07 157.12 for 2).
- Each role keeps its own skin colours (governors worn yellow, pirates red, stations dark blue); the glass, glow and movement of the approved sample go on top. The sample itself was blue.
- The world sits right of the middle and the panels keep to the left, so it can be seen on every screen. The wide ones (map, building lists) still take the full width.
- The picture of the sky is drawn smaller on a machine that cannot keep up, and after that the blur behind the panels goes too.
- Red stays on for as long as an attack on you has a clock running, a six-hour bombardment included. A company mate calling for help does not turn your screen red.
- Calm is kept in the browser, for each player name, and not in the save. It starts on when the system asks for less movement.
- Tips say what a word means and what moves it. They never mention the long goal, because anybody can read the file.
- Level and how far it is to the next one are in the top bar for every role.
- There is no daily experience limit up to level 4. From level 5 the first 120 a day count in full and a quarter of the rest does (`xp` in `data/rules.json`).
- The three smallest ships jump faster than the two minutes a jump takes in bigger ones: 42 seconds, one minute, 90 seconds. Their first trips are then over in minutes.
- Captains, pirates and commanders each have their own first times, paid once, shown on Home. The governor's list is unchanged.
- A pirate always has one lone trader near by to rob. The next comes three minutes after a robbery, and later each time in a day. Small ones carry no papers, so the Republic does not send a battleship for them. Alignment, flagged goods and heat work as before.
- A commander can call in a freighter at any time. It leaves material and food for a fee. The first takes a minute, each later one in the same day a third longer, up to 45 minutes.
- Modules cost less and take seconds to hours early on, and both grow with the commander's level up to level 6 and with copies. A station has 9 slots at level 1 where it had 4, because slots, not work, were what stopped a commander.
- New stations buy alloy, composite and circuitry from passing ships by default, up to 1,500 of each.
- The commander's first chapter asks for three ships, not ten. A scout costs 12,000, not 10,000.
- Level 9 takes 18,600 experience, not 17,500. Without it the faster start made the reference company finish on day 335; with it, day 345.
- Trade income is left alone. A lone captain earns about half as much a day after the first week, because the price gaps near by get used up, and the big ships stay months away.
- A ship that has surrendered no longer calls for help, and ships that arrive in the middle of a round fight with their usual orders. Before this, the round failed with an error.
- Governors keep their daily experience limit from level 2 on; without it they reached level 3 in 36 minutes while the other roles take hours (Claude, at the merge).
- The satellite turret and mine cluster take about two minutes to build at level 1, like a station's other first pieces (Claude, at the merge).
 
## Astra 0.1.1 / 01_host
God grants 100 million, top level and trust, and a battleship for ship roles. Alignment stays put. Ship changes wait for idle hulls, preserve cargo and unfit excess gear. Manual ships can hold, move one lane, attack an exposed ship or return to traffic. Host skips run up to 30 days at once, including NPC traffic and while paused. Host history shows the latest 50 entries.
 
## Astra 0.1.1 / 02_clips
Kept the clinic and works cards with fresh replacement filenames, no fallback or film credit. Removed both original clips in this clone only.
 
## Astra 0.1.1 / 03_map
Desktop map uses the available window. Name search offers known names and stop numbers. Uncharted names stay on the host. Empty planets are listed in text.
 
## Astra 0.1.1 / 04_logbook
Record stop contents on arrivals, scans and trades. Only known wreck names enter the book. Prices use saved observations, never current quotes. Old chart-only points cannot prove a visit, so they show an unknown date. Older saves reconstruct missing place lists from the chart. Sort by reachable jumps unless recent is chosen.
 
## Astra 0.1.1 / 05_shakedown
Running follows remaining lanes then heads for the nearest known reachable Republic planet or Earth. Each hot cooldown costs 18 hull per minute before departure, configurable in pursuit.json. Running dry after launch starts a fight. A station engaging the pursuer breaks the chase. Paying or successful talk resumes the course. The existing unanswered default stays in force.
 
## Astra 0.1.1 / 06_jobs
Estimates use current avoid marks and launch fuel and include both escort legs. Open-ended jobs say when the target is unknown. The explicit course wins, then the first matching accepted mission, then the ordinary station.
 
## Astra 0.1.1 / 07_fuel
At normal seller stock, independent fuel for 1/20/30 units costs 35/711/1,069 credits. Republic sellers charge 22/443/666. Relief pays 500 plus goods at level one. Kept rates unchanged. At half the wallet a fill needs the exact price, quantity and balance confirmed. Above the wallet the ordinary insufficient funds rule applies. Two trading fixtures now switch off random encounters. Pursuit tests explicitly check the automatic resumption after timeout.
 
## Astra 0.1.1 / 08_media
Earth Home uses the tutorial on the first step and Earth orbit afterwards. Company battle calls use bad signal. Giant mining uses the scoop card until filled. The server settles a spin immediately, and only the visible balance waits for landing or leaving the screen.
 
## Astra 0.1.1 / 09_math
Test pilots pay hails when at the controls. Matched withdrawals compare four seeds from identical developed bases with 15k freight per flyer, plus one asymmetric 30k case. Reference calendars separately include the initial climb. Proposed tuning is for review only.
 
## Astra 0.1.1 / 10_faults
An escaped combatant cannot pull a new attacker across the map. Destruction frees docked ships at planets as well as stations. A raid records the defending company before ownership changes. The existing partial-fund refund now also covers the pre-start window when Anchor begins. Fully funded attacks retain their prior behavior.
