# Tarkov Squad Board

A desktop companion for Escape from Tarkov squads. Sign in once, and your squad shares quest progress, map marks and live positions. The app reads the game's own screenshots and logs, so most things fill in by themselves.

## Features

### Quests
- Every quest with its trader, level, keys, markers and cameras, plus Kappa and Lightkeeper tags.
- Squad progress side by side: see who can do what, and what you can queue together.
- Quests you start and finish tick themselves from the game logs, with a **Started** tag and filter.
- Fence's Compensation for Damage quests and story-gated quests stay locked until you qualify.
- PvP and PvE quest data.

### Maps
- A shared map for every location, with quest spots for the quests you pick.
- Extracts drawn on every lined-up map with an exit-sign icon (toggle with **Extracts**).
- **Your extracts only:** screenshot the in-raid extract list and the map shows just the ones you have. With squadmates in the same raid, **green** means everyone has it and **yellow** means only some of you do.
- **Live positions:** press Print Screen in raid and your dot, with the direction you face, appears on the squad's map.
- Full-screen map that always fits the screen, plus a floating map that stays on top of the game.

### Map Setup (admins)
- Line up any map by tapping three or more extracts (or use **Quick mark extracts**).
- Every quest spot Tarkov.dev knows is then placed automatically; confirm them in one press.
- Replace a map's picture, mark extra quest spots by hand, or mark an objective as "no marker needed".

### Stash helper
- **Single item:** hover an item and press **Alt+Shift+I**. A card says **KEEP** (a quest or hideout upgrade still needs it), **FLEA** or **TRADER**, with prices after fees, price per slot, and which trader pays most.
- **Whole stash:** the **Stash** tab reads a screenshot of your stash or an open container and outlines every item: green keep, blue flea, yellow trader. Only as many as you still need are marked keep.
- PvE or PvP prices from Tarkov.dev, refreshed every hour.

### Ammo
- Pick a caliber to see each round's tier against armor classes 1–6, its stats and price.
- Damage-per-hit chart against each armor class, and shots to kill on the head, chest, stomach, legs and arms, with or without armor (an estimate from the community's armor formulas).

### Hideout and traders
- Hideout station levels fill in from screenshots of the Hideout screen (or set them by hand), so "keep" only counts upgrades you still need.
- Pick your game edition in Settings for your starting stash level.
- Screenshot the Traders screen and your standing and loyalty level fill in for each trader.

### Housekeeping
- Optional clean-up deletes Tarkov screenshots older than 1, 3 or 7 days.
- Updates download by themselves; an **Update** button by the version number restarts into the new one.
- The app only reads the game's screen, screenshots and logs. It never touches the game's files or memory.

## Keybinds

### Anywhere
| Keys | What it does |
| --- | --- |
| **Alt+Shift+M** | Show or hide the board |
| **Alt+Shift+I** | Stash helper card for the item under the cursor |
| **F11** | Full screen on or off (the app opens full screen) |

### In game (the app watches your Screenshots folder)
| Keys | What it does |
| --- | --- |
| **Print Screen** in raid | Shares your position with the squad |
| Double-press **O**, then **Print Screen** | Reads your available extracts |
| **Print Screen** on the Traders screen | Updates trader standings and loyalty levels |
| **Print Screen** on a quest's page (Traders → Tasks) | Ticks the quest if it says completed |
| **Print Screen** on the Hideout screen | Updates station levels from the bar along the bottom (scroll it and repeat for the rest) |
| **Print Screen** on your stash | Ready for the **Stash** tab |

### Full-screen map
| Keys | What it does |
| --- | --- |
| **+** / **−** | Zoom in / out |
| **Q** | Show or hide the quest list |
| **Esc** | Cancel marking, or leave full screen |

## Quests not syncing?

The game doesn't write every quest completion to its log, so some finished quests can stay unticked.

1. **Read your whole history:** Settings → Game folders → **Read past logs**. This goes through every log folder the game has kept.
2. **Screenshot the quest:** in game, open Traders → **Tasks**, select the quest, and press **Print Screen**. If the page says **completed**, the app ticks it within a few seconds.
3. **Tick it by hand:** press **Complete** on the quest's card in the Quests tab.

Checks if nothing ticks at all:
- Settings → Game folders: **Tick quests from game logs** is on, and the Logs folder points to the game's **Logs** folder (for example `C:\Battlestate Games\EFT\Logs`).
- The Screenshots folder points to `Documents\Escape from Tarkov\Screenshots` (the one the game saves Print Screen pictures to).
- Quests that need something the logs can't show (Fence standing, a story chapter) say so on their card.

Tip: run the game in **Borderless windowed** mode so the floating map and stash card can show on top of it.
