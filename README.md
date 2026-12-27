# Tarkov Buddi App

A desktop companion for Escape from Tarkov squads. Sign in once and your squad shares quest progress, map marks and live positions. The app reads the game's screenshots and logs, so most of it fills in on its own.

## Features

### Quests
- Every quest with its trader, level, keys, markers and cameras. Kappa and Lightkeeper quests are tagged.
- Your squad's progress side by side: who can do what, and what you can run together.
- **Squads:** a name and a 6-letter code to share. You can be in as many squads as you like; pick one as **Active** on the Squad tab. Your map position, quest progress and raid plan go only to your active squad. Your other squads see just your name and level.
- Quests tick themselves from the game logs as you start and finish them.
- Each card shows the trader and what last updated it: the game **Log**, a screenshot (**SS**), **Manual** or TarkovTracker.
- Quests you can't take yet (Fence's Compensation for Damage, story-locked ones) stay locked until you can.
- PvP and PvE.

![Quests tab with started tags from the game log](docs/screenshots/quests.jpg)

### Quest tree

**Quests → Quest tree** shows each trader's quests as branches: every quest sits under the one that unlocks it, and anything else it needs (your level, another trader's quest, a key) is listed under its name in green or red. Dots show done, available, needs level, locked and failed; squadmates who've finished a quest show as coloured dots. Filter to Kappa quests, hide finished branches, or search for a quest to see the path to it. Click a quest to open it on the Quests page.

### Story

- **Every story chapter** (Tour, Falling Skies, Boreas, The Ticket and the rest), read from the wiki: how to start it, every step, and the wiki's tip for each one.
- **Branches:** steps that depend on your earlier choices sit under their "If you…" heading; The Ticket's steps are grouped by ending.
- **Click a step** for its tip and the wiki's pictures of where to go (click a picture to see it full size).
- **Tick steps** as you do them. Your active squad sees how far you've got.
- **On the map:** add a chapter to your raid plan for a map and its steps there show up with the quests, with markers where a spot is known and the wiki's pictures in the pop-up.
- **The game nudges the app:** when Tarkov shows a story update, the app notices and asks you to tick off the step (it learns which chapter each update belongs to).

### Maps
Every location, with extracts, quest spots and your squad on it. Full screen fits any monitor, and there's a floating map that stays on top of the game.

**Finding your way**
- Pick a map on a **Select location** screen laid out like the game's. It shows how many quests you've planned on each map.
- Press Print Screen in raid and your dot shows up, facing the way you are. Your squad sees it too.
- The map follows your floor on Factory, Labs, Interchange, Reserve, Shoreline, Icebreaker and Streets, and zooms in on the building you're in.
- A compass in the corner points north.
- When a raid loads, that map opens full screen. When the raid ends, it leaves full screen.

**Extracts**
- Extracts and transits on every map. Transits use a pink extract sign.
- Click an extract for a line from where you are, the distance, and what it needs (power, a key, paying).

**Quests on the map**
- Plan a raid on the Quests tab and the map numbers your quests. Your squad's show faintly.
- The plan lists what to bring: items to plant, keys, and the gun, ammo or gear a quest wants.
- Click a quest marker for the objective, the key you need and the quest's pictures from the wiki. Click a picture to see it full size.
- Kill zones are outlined in red and say who to kill. Extracts a quest wants you to use are ringed.
- Quests whose spots aren't all on the map yet say **Unmarked** or **Partly marked**.

**Layers you can switch on**
- Boss spawns (click one for its spawn chance), power switches, hazards and the best keys on the map.
- **Stashes:** buried and hidden stashes.
- **My keys:** press **Pick my keys** and tick the ones you own. Every door they open turns green.
- **Lootables:** press **Pick lootables** to choose which containers show (safes, PC blocks, weapon boxes, jackets…) and turn on loose loot spots. Type an item name to see only the spots that can spawn it.
- Labs keycards are coloured like the card.
- **Reserve:** the buildings named after chess pieces.
- Markers on a different floor fade out.

**With your squad**
- **Drop a marker:** click the map and add a note (Loot, Danger, Meet here). It lasts 6 hours.
- **Spectating:** dead and watching a squadmate? Press Print Screen and their marker moves to where they are. Keep your name in the app the same as in game.
- **Death markers:** press Print Screen as the screen fades. If you weren't at an extract, you get a red ✕ after the raid.

**Airdrops**
- **Crate landed:** click where a crate came down. Everyone's landings build up the **Airdrops** layer, so the drop spots fill in over time.

![Full-screen map with a quest marker pop-up](docs/screenshots/map.jpg)

### Prices

- **Every item:** the **Prices** tab shows every item as its in-game picture, sized like in your stash, with the best price on it and a border coloured by where to sell: blue for the flea, yellow for a trader. Hover for both prices, click for details. Prefer a table? Switch to **List** for the lowest flea listing (and what you get after the fee) next to the best trader's price.
- **Filters:** search by name, or pick a category the way the game's handbook groups them (Barter items, then Info items, Household materials…; Medication, then Injectors…).
- **Sort** by price per slot, flea, trader or name. **Only what I can sell on the flea** hides what's banned or above your level.
- **Refresh prices** fetches the latest from Tarkov.dev (PvE or PvP, whichever you play).
- **One item in game:** hover it and press **Alt+Shift+I** for a card with both prices, coloured the same way. **Item details** shows every trader offer and what still needs it.
- **Money:** roubles, euros and dollars, read from any screenshot of your character or a trader.
- **Barter costs:** add the trader barters you plan to do, type what each item costs you, and get the total, with a combined list of everything they take. Costs are saved per item, and blanks can use the lowest flea price.

![Prices tab listing items by value per slot](docs/screenshots/prices.jpg)

![Item details on the Prices tab](docs/screenshots/item.jpg)

### Ammo
- Pick a caliber to see each round's tier against armor classes 1–6, its stats and its price.
- Damage per hit against each armor class, and shots to kill by body part. These are estimates from the community's armor formulas.
- The cheapest flea price for each round (or *not on flea*), plus where you can craft or barter it.
- Pick a round to see every craft and barter, what each takes and roughly what that works out to per round.

![Ammo tab with tiers, damage chart and shots to kill](docs/screenshots/ammo.jpg)

### Guns
- An S to D tier list for each type of gun, from assault rifles to revolvers.
- Guns are ranked against their own type on best ammo, recoil, ergonomics and fire rate, using Tarkov.dev's live stats. Click one for the breakdown.
- **Build maker:** pick a gun and a goal (lowest recoil, best ergonomics, or balanced) and a budget, and it works out the best set of parts: only parts that fit and go together, priced the cheapest way you can buy each one. Pin a part (a scope, a light) to build around it, or take one out.
- **Build from screenshot:** screenshot a modded gun's inspect window (right-click → Inspect). The app reads the gun and every attachment, and checks them against the screenshot's stats so look-alike parts don't get mixed up.
- Every build gets a **shopping list** with the cheapest place to buy each part, going by your trader levels. Save builds, or put one together by hand.

### Kappa items
- Every item Collector wants, with pictures and your progress.
- Mark items **Found** when they're in your stash, and **Hand in** when you give them to Fence. Your squad sees what you hand in.
- Each item shows which squadmates still need it.

### Bosses
- Every boss with a full-body picture, and its spawn chance on each map in PvP and PvE.
- When and where cultists spawn, with a live clock for both raid times.
- How many guards come along. Health is laid out like the in-game health screen, for the boss and each kind of guard.
- The rare items each one can have, how often, and what they're worth.
- Pick a map to see only who spawns there. The numbers come from Tarkov.dev and refresh hourly.

### Season
- The current PvP season (Season 2, UNTAR Control): time left, the rules, the UNTAR tasks, extracts, the flea market, and where Battle Pass documents drop.
- **Modifiers:** plan a seasonal character. It adds up your points and blocks picks that can't go together.
- **Achievements:** a checklist, with the modifiers each one needs.
- Your picks and ticks stay on your computer.

### Cultist Circle and Scav Case
- Every Cultist Circle tier with its timer and rewards.
- **Sacrifice calculator:** add up to 5 items and see the value, tier and timer. Pick the tier you're aiming for and it finds the cheapest items to get there. It warns you before you sacrifice something you still need.
- **Unique sacrifices:** every fixed recipe (figurines, LEDX, Bitcoin, Kappa and more), with rewards, timers, and whether it works once or every time.
- **Scav Case:** what each option costs today, how long it takes, and what kind of loot it brings back.

### Hideout and traders
- Station levels fill in from screenshots of the Hideout screen, or set them yourself.
- Screenshot the Traders screen and your standing and loyalty levels fill in.
- **Read past screenshots** (in Settings) goes back 7 days for quest progress.

![Hideout tab with station cards and requirements](docs/screenshots/hideout.jpg)

### Housekeeping
- Optional clean-up of old Tarkov screenshots (1, 3 or 7 days).
- Updates download on their own. Press **Update** by the version number to restart into the new one.
- Click the version number for the patch notes.
- The app only reads the screen, screenshots and logs. It never touches the game's files or memory.

## Settings

- **Prestiged?** Reset your quests in Settings and pick the date to read game logs from, so old completions don't come back. A copy of your progress is kept.
![Settings, including keybinds and game folders](docs/screenshots/settings.jpg)

**Startup:** turn on *Start with Windows, in the tray* and *Open the board when Tarkov starts*, and the app waits in the tray and opens as soon as the game starts. Closing the window then keeps it in the tray; use the tray icon's **Quit** to close it fully.

## Setting up your Screenshots folder
The app reads your position and quests from the screenshots Tarkov saves. It finds the folder by itself: it asks Windows where your Documents really are (OneDrive included) and looks around your user folder, then uses the one with the newest screenshots. To pick a different one, press **Find it for me** in **Settings → Game folders**: it lists every Screenshots folder it finds (how many screenshots, newest one) with **Use this** to switch.

If it finds none, set it up like this (the same steps are in Settings):

1. **Check Tarkov's screenshot key.** In Tarkov, open **Settings → Controls** and find **Screenshot**. It's **Print Screen** unless you changed it; any key works.
2. **Take one screenshot in game** (in a raid or on any menu). Tarkov only makes the Screenshots folder after your first screenshot.
3. **Open the folder.** In File Explorer, click the address bar, paste `%USERPROFILE%\Documents\Escape from Tarkov\Screenshots` and press Enter.
4. **Not there? OneDrive may have moved your Documents.** Try `%USERPROFILE%\OneDrive\Documents\Escape from Tarkov\Screenshots`.
5. **Still not there?** In File Explorer, right-click **Documents**, choose **Properties** and open the **Location** tab to see where your Documents really are. The folder is `Escape from Tarkov\Screenshots` inside it.
6. **Copy the folder's path:** with the Screenshots folder open, click the address bar and press **Ctrl+C**.
7. **Paste it in the app:** **Settings → Game folders**, click the **Screenshots folder** box, press **Ctrl+V**, then **Save**.
8. **Test it:** in a raid, press your screenshot key. Your dot appears on the Maps tab within a couple of seconds.

Keep Tarkov's own file names (they hold your position), and use **Screenshot clean-up** in Settings to keep the folder small.

## Keybinds

The two global keys can be changed in **Settings → Keybinds** (use Ctrl or Alt plus another key).

### Anywhere
| Keys | What it does |
| --- | --- |
| **Alt+Shift+M** | Show or hide the board |
| **Alt+Shift+I** | Price card for the item under the cursor |
| **F11** | Full screen on or off (the app opens full screen) |

### In game (the app watches your Screenshots folder)
| Keys | What it does |
| --- | --- |
| **Print Screen** in raid | Shares your position with the squad |
| **Print Screen** as you die | Marks where you died (not when you're at an extract) |
| **Print Screen** on the Traders screen | Updates trader standings and loyalty levels |
| **Print Screen** on a quest's page (Traders → Tasks) | Ticks the quest if it says completed |
| **Print Screen** on the Hideout screen | Updates station levels from the bar along the bottom (scroll it and repeat for the rest) |

### Full-screen map
| Keys | What it does |
| --- | --- |
| **+** / **−** | Zoom in / out |
| **Scroll wheel** | Zoom in / out, toward the cursor |
| **Q** | Show or hide the quest list |
| **Esc** (tap) | Step back: close a wiki picture, then a quest marker's details, or cancel marking |
| **Esc** (hold) | Leave full screen |

## Quests not syncing?

The game doesn't write every quest completion to its log, so some finished quests can stay unticked.

1. **Read your whole history:** Settings → Game folders → **Read past logs**. This goes through every log folder the game has kept.
2. **Screenshot the quest:** in game, open Traders → **Tasks**, select the quest, and press **Print Screen**. If the page says **completed**, the app ticks it within a few seconds.
3. **Tick it by hand:** press **Complete** on the quest's card in the Quests tab.

Checks if nothing ticks at all:
- Settings → Game folders: **Tick quests from game logs** is on, and the Logs folder points to the game's **Logs** folder (for example `C:\Battlestate Games\EFT\Logs`).
- The Screenshots folder points to `Documents\Escape from Tarkov\Screenshots` (the one the game saves Print Screen pictures to).
- Quests that need something the logs can't show (Fence standing, a story chapter) say so on their card.

Tip: run the game in **Borderless windowed** mode so the floating map and price card can show on top of it.
