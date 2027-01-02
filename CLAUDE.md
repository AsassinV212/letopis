# Letopis ("Летописец")

Browser simulator: creatures on an island evolve, discover the properties of things and
eventually build a civilisation. Presented as a living map drawn by a chronicler, ink on parchment.

Language: talk to the user and write the UI in Russian; code, comments and commits in English.

## Principles
- Behaviour emerges from genes, memory and world rules. Never script outcomes ("in year 300 discover iron").
- The player observes but can intervene at any moment.
- The map shows only what creatures have learned. The unexplored stays blank parchment.
- People are what one watches. Animals are small and pale on the map, only the chosen one is drawn in full colour (user's decision).
- The chronicler remembers everything any tribe has charted. A tribe forgets land nobody has seen for years.
- People are a separate kind, never evolved from animals. Only people lift the fog, and animals are drawn
  only on charted land.
- One island shared by everyone. Tribes differ in *knowledge* of it, not in worlds.
- Enmity grows out of the world: of crowding, thefts and blood, never of a timer or a die. Nobody declares war, leads a raid or signs a peace.
- The camera does not fly to events (user's decision). The flight is written and switched off: `FLIGHTS` in `game.ts` is empty,
  meant for something really big later; the first iron may be the first to get it. A click on a line of the chronicle only points at the place.
- Do not write code for later stages ahead of time.

## Tech rules
- TypeScript, Vite, Canvas 2D, Vitest. No runtime dependencies. No image assets, everything is drawn by code.
- `src/sim` must not import from `render`, `ui`, `app` or touch browser APIs.
- Determinism: same seed + same commands = same world.
  - Randomness only through `Rng`. No `Math.random`, `Date` in `src/sim`.
  - No `Math.sin/cos/exp/pow/tanh/hypot/atan2/log` in `src/sim` (results may differ between engines).
    `+ - * /`, `Math.sqrt`, `abs`, `floor`, `min`, `max`, `imul` are fine.
  - The player changes the world only through `world.command()`.
- Fixed step; speeds x1, x5, x20 and pause.
- Islands have a size (`CONFIG.world.sizes`), and the cap on creatures grows with the area. Saves without a size are 160.
- Target: 1000 creatures at 60 FPS on a normal PC at x1. Neighbour lookup goes through the spatial grid.
- Speeding up a step must not change its outcome: compare saves of a grown world before and after, byte for byte.
  Work that comes once a quarter is spread over frames where it can be (`borders.ts`).
- All balance numbers live in `src/config.ts`.
- `scripts/headless.ts` runs directly in Node, so imports carry the `.ts` extension and enums are not allowed.

## Layout
- `src/config.ts`: balance
- `src/sim`: simulation, runs without a browser
  - `world.ts` owns the state and the step order; `behaviour.ts` is senses -> brain -> action
  - `brain.ts` + `genome.ts`: a genome is 8 visible traits followed by brain weights
  - People are `Creature`s with `tribe > 0` and `species === 0`; `tribes.ts` makes and ends tribes.
    Statistics of genes and the acceptance criteria cover animals only
  - `things.ts`: a thing is one number, material and form. What comes of a trial follows from the properties
    in `CONFIG.materials`; there is no list of recipes and none may be added. Which plants are poisonous
    depends on the seed
  - `finds.ts`: things lying on tiles, derived from the seed; only picked plants are state
  - `mind.ts`: bag, memory and job of a person, teaching, the chronicle. What is known lasts for life and is lost
    to the tribe when its last keeper dies; only doubts ("nothing comes of it") fade. `waysOf` keeps what a person knows decoded,
    so change `lore` only through `learn`, `doubt` and `fade`
  - `work.ts`: how people use what they know (food, fire, weapons) and what they try out of curiosity.
    Plans may use nothing but the person's own `lore`. They come from need and curiosity, not from the brain's
    wish to explore, and fill the spare time (rest, herd). Tied to one brain output, a craft dies out within
    a hundred years although everybody remembers it: brains drift
  - `knowledge.ts`: a map of the island: one of the chronicler, one of each tribe with how fresh every tile is
  - `territory.ts`: land belongs to those who spend the most time there; it is counted, never assigned
  - `society.ts`: bands, and what follows when they live apart or among strangers for years (a new tribe, a union).
    Runs four times a year. Nobody decides to split, so do not add leaders or orders for it
  - `houses.ts`: log houses. A roof keeps warm and lets more people live side by side, up to what the land around
    feeds (`houseRoomMost`); that limit, not the cap on creatures, is what holds the number of people. Villages are
    not planned: whoever knows how builds next to the houses that stand
  - `diplomacy.ts`: trust between tribes that have met and the agreements it allows. Talks raise it, taking things on the
    land of others in front of them lowers it. Passage and help are promised by word and live as long as the two who
    promised; friendship and alliance are signed, which takes signs (coal on stone) on both sides, and run for a term
  - `feud.ts`: enmity. People short of room blame the strangers around (`jostle`), so neighbours who talk a lot stay friends and
    those who rarely meet end up enemies (`weigh`). Enemies do not talk, trade or marry; they fight when they come close and
    are not clearly weaker (`stanceTo`). A raid is somebody with a weapon and a grudge calling those around: who feels like it gathers,
    eats, marches, fights, brings down a house each and goes home (`Trip.raid`). Losses and years wear enmity down
  - `events.ts`: which entries of the chronicle are great events (`Sign`). A first is great once per island. A new kind of entry needs
    a place in `EventKind`, and if it is great one in `Sign`, `SIGNS` (`render/signs.ts`), `GREAT` (`ui/words.ts`) and `textOf` (`ui/chronicle.ts`)
  - `settlements.ts`: houses that stand close together get a name; `survey` finds them anew four times a year. Nobody founds
    one. It belongs to the tribe most of its inhabitants are from, whoever built the houses
  - `paths.ts`: how worn every tile is and which are paved. Only purposeful walks (`tread` in `behaviour.ts`) wear the ground,
    otherwise grazing around a village turns it into one bare patch. Walkers lean towards worn tiles, and this makes the roads:
    never compute a route or lay a road between two places
  - `trade.ts`: two people who talk swap when each prefers the bag they would have afterwards. Worth is personal (`worthOf`):
    what one can do with a thing, how many one has, how hungry one is. There are no prices and none may be added.
    A deal with a stranger is remembered; who needs such a thing and cannot make it goes there again (`Job.trip`).
    Hunger breaks a trip off, and `Mind.pending` keeps it until they have eaten
  - `serialize.ts`: full state; a loaded world must continue identically (tested).
    A new field in `CreatureState` is saved automatically, new world state must be added by hand
- `src/render`: map layers, creatures, camera. `mapLayer.ts` caches chunks and repaints only changed ones,
  `borders.ts` draws territories and agreements, `houses.ts` the houses, `roads.ts` trails and roads (part of the cached chunks),
  `places.ts` the names of settlements, `signs.ts` the marks of great events, `war.ts` raids and fights. Below `AFAR` pixels per tile everything is a sign
  drawn by `afar.ts`: one path per colour, never one call per creature. Whatever is new on the map needs such a sign too.
  Everything on screen goes through the eyes of `Renderer.viewedTribe`.
  Colours live in `palette.ts` ("night ink") and in `:root` of `src/ui/style.css`, nowhere else unless a thing has its own.
  `layers.ts` says what the player wants to see; whatever is new on the map needs a switch there and a line in `layersPanel.ts`,
  which is the legend of the map too
- `src/ui`: sections, cards, charts, god mode. `words.ts` puts things, facts and jobs into Russian, `icons.ts` draws the icons,
  `chronicle.ts` lists entries of the chronicle for the island, a tribe or a settlement
- `src/app`: game loop, input, storage. The map fills the window and panels float over it: `Game.open` shows one view in the
  drawer, `Game.close` puts it away with what it was about, `Game.setBare` hides everything. The camera is told how much
  the drawer covers (`setCovered`), so flights end in what is left free
- `scripts/headless.ts`: ten-seed acceptance run
- `tests`: Vitest

## Commands
- `npm run dev`, `npm test`, `npm run build`
- `npm run headless`: acceptance run (`-- --years 200 --seeds 10`)

## Acceptance run
- Criteria are constants at the top of `scripts/headless.ts`, fixed before the first run.
  Fix the world, never the criteria. After tuning, confirm on seeds that were not used for tuning.
- When a population starves or dies out, first measure what creatures actually do (action shares,
  energy, mates in sight). Past "balance" problems were behaviour bugs.

## GitHub rules
- Everything is stored on GitHub. After each finished piece: tests, build, clear commit, push right away.
- Each stage has its own branch (`stage-1`, ...). Merge into `main` only after the user's approval, then tag `v0.1`, `v0.2`, ...
- No force push. Never commit keys, `.env`, `node_modules`, `dist`.
- Actions run tests on every push and publish `main` to GitHub Pages.
- End of session: `git status` clean, everything pushed, give the user a link to the last commit.
