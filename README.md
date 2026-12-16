# THE ESCAPE

*One prison. One chance. Your decisions decide everything.*

A 2.5D prison-escape adventure that runs in the browser. Rick, Mike and Officer James are played by Claude in real time. They react to whatever you type, remember what you've told them, and change the game: trust, suspicion, health, items and story leads.

## Run it

You need Node.js 18 or newer and an Anthropic API key.

```powershell
npm install
```

```powershell
$env:ANTHROPIC_API_KEY = "sk-ant-..."; npm start
```

Then open http://localhost:3000.

Optional environment variables:
- `ESCAPE_MODEL`: defaults to `claude-opus-5-5`
- `ESCAPE_EFFORT`: defaults to `low`, which keeps replies quick
- `PORT`: defaults to `3000`

The title screen shows whether the AI is connected. Without credentials you can still explore, but nobody will talk to you, and no replies are faked.

## How to play

- **WASD / arrows** to move, **E / Space** to interact, **Esc** to leave a conversation or open the menu, **M** to mute.
- The prison is a side-view cutaway. Walk with **A/D** (or arrows), and use **W/S** for stairs, ladders and doors.
- Press **E** to search, talk, or hide in alcoves, carts and shadows. Hold **Shift** to sneak. At night, guards spot you in their flashlight beams, cameras and the searchlight sweep the floors, and guards hear you running.
- Press **J** for your journal: escape routes, clues, and what each character remembers about you.
- On touch screens, use the joystick, the **E** button and the **SNEAK** toggle.
- Progress saves automatically, and **Continue** on the title screen picks up where you left off.
- Follow the **Objective** panel in the top right.

**Stages:** 1 · Survive (explore and meet the yard) → 2 · Plan (build trust, find leads and items) → 3 · Escape (a power-cut night with a 2½-minute window).

**Endings:**
- **Escaped**: through the storm drain or out of the laundry.
- **Caught**: suspicion or health runs out, you're seen by a flashlight, betrayed, or out of time.
- **The Truth**: the unexpected twist.

## How the AI works

- `server/characters.js` holds each character's personality, secrets, and the information and items they can hand over.
- On every message the client sends the conversation so far, the character's memories, recent prison events and the current game state. Claude replies with structured JSON: the reply, a mood, changes to rapport, suspicion and health, new memories, and any reveal, item given or item taken.
- The game checks every reveal and item against its own rules (for example, Rick only reveals the drain once his trust is at least 40), so stats and story progress can't be skipped by sweet-talking the model.
- API failures show up in the conversation with a retry button, and the game keeps running.
- At the end, Claude writes a short epilogue based on how your run went.

## Playing without an API key

The game works without any key. If the AI isn't available, Rick, Mike and Officer James switch to built-in offline dialogue. They still understand what you type (greetings, questions, jokes, bribes, threats), remember things about you, and drive the story: trust, suspicion, clues and items all work. The title screen shows "Offline mode" when this is active.

For full AI conversations, either set `ANTHROPIC_API_KEY`, or run `ant auth login` to sign in with your browser (no key needed), then restart the server.

The earlier top-down version is kept in `versions/topdown/`.

## The Great Escape (stealth platformer)

A separate, standalone game lives in `public/great-escape/`. With the server running, open http://localhost:3000/great-escape/ (no API key needed).

- Five levels: The Cell, The Guard Patrol, Security Block, Maximum Security and The Final Escape.
- Desktop controls: ← → or A D to walk, Space or E to interact, climb and hide, Esc to pause, R to restart.
- Phone controls: on-screen ◀ ▶ buttons and an action button that changes with context.
- Progress, stars and settings are saved in the browser.

### The AI Warden (Claude)

The guards are run by an AI Warden that adapts to how you play.

- **It watches.** The game records your habits: which hiding spots you use, how long you wait, whether you tail guards, and what catches you. "Meet the AI Warden" on the menu shows this file and has a button to wipe it.
- **It plans.** Before each level, `POST /api/warden` sends that summary to Claude (`claude-opus-5-5`, structured JSON output). Claude returns a player profile, a briefing, tactics and radio lines. Tactics cover guard speed, reflexes, flashlight range, camera speed, glancing back, and which kind of hiding spot to search. The server clamps every number (`server/warden.js`) so the level stays beatable.
- **It talks.** Guards say Claude's radio lines when they get suspicious, give chase, lose you, hear an alarm or search a hiding spot.
- **It judges.** After each escape, Claude grades the run (S–D) and gives a tip.

Without credentials, a rule-based built-in Warden (`public/great-escape/ai.js`) does the same jobs. The game says which one is in use ("LIVE" or "BUILT-IN"). To use Claude, run `ant auth login` or set `ANTHROPIC_API_KEY`, then restart the server.

## AI upgrade (Warden 2.0, characters, endings)

- **Adaptive Warden**: profiles you (Silent Strategist, Speed Demon, Shadow Master, Master Deceiver, Reckless Prisoner), lists the habits it detected and how it is countering each one, changes patrol routes, speed, reflexes, flashlights, cameras and pauses, searches your favourite hiding spots (marked 🔦), stages events and gives a personal briefing. The engine caps how many counter-measures a level can stack, so no level becomes impossible.
- **Talk to characters** (Rick, Officer Dale, Mags, Doc) in your own words. Each has a personality, a secret, trust, suspicion and memory. Claude proposes one action from a fixed list and the engine checks the rules before anything happens.
- **Events**: shift change, camera malfunction, inmate fight, lockdown drill, informant tip and surprise inspection. They never start during a chase.
- **Five ways out** of the final wing (main gate, storm drain, maintenance tunnel, laundry van, transport bus), each with requirements the engine checks.
- **Six endings** decided by game state (Escape, Master Escape, Betrayal, Inside Job, Truth, Warden's Victory), with an AI-written epilogue, a final report and 10 achievements.
- **Meet Your Warden** dashboard, opening cinematic, optional Warden voice, prison ambience.
- Server: `/api/talk`, structured JSON schemas, timeouts, retries, caching and de-duplication. Without credentials everything falls back to the built-in mode, which is clearly labelled BUILT-IN instead of LIVE.

## Live Warden & memory update

- **Live adaptation**: during a level the Warden reviews what its guards and cameras actually saw (hides nobody saw don't count) and makes up to 3 bounded changes: search a hiding-spot type more often, add glance-backs, retime patrols, widen flashlights, tighten cameras, or stand down when you change strategy. In LIVE mode Claude picks from the options the engine allows; offline, rules decide.
- **Persistent memory**: past captures, failed and successful strategies, routes used, and plans leaked by informants. Briefings reference them ("I remember your little laundry-van incident"), and a remembered route gets a guard sweep when you approach it.
- **Mike and Officer James** join Rick, Dale, Mags and Doc. Tell Mike your plan and he secretly reports it, unless he trusts you enough to confess. Show James 3+ WARDEN FILES calmly and he becomes an ally: he cuts the final wing's cameras and opens the Security Control Room route.
- **Voice chat**: 🎤 speak to characters (browser speech recognition) and hear each one answer in their own voice. Typing still works, and both have the same consequences.
- **New events**: inmate alliance, suspicious guard, secret opportunity, prisoner betrayal (each validated against game state).
- **Dashboard**: predictions and an observation → decision → execution log covering decisions before and during each level. Plus a pause screen with objective and security, a Warden quip when you're caught, a red edge pulse when spotted, and an escape celebration.
