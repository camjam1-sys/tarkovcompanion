# Tarkov Buddi App

A desktop companion for Escape from Tarkov squads. Sign in once, and your squad shares quest progress, map marks and live positions. The app reads the game's own screenshots and logs, so most things fill in by themselves.

## Features

### Quests
- Every quest with its trader, level, keys, markers and cameras, plus Kappa and Lightkeeper tags.
- Squad progress side by side: see who can do what, and what you can queue together.
- **Squads:** your squad has a name and a 6-letter code to share. Playing with another group? **Join a squad for a raid** with their code: for 4 hours the Squad page, map and plans show that squad, and you stay in your own.
- Quests you start and finish tick themselves from the game logs, with a **Started** tag and filter.
- Each quest card shows the trader's picture and a status pill saying what last set it: game **Log**, a screenshot (**SS**), **Manual** or TarkovTracker.
- Fence's Compensation for Damage quests and story-gated quests stay locked until you qualify.
- PvP and PvE quest data.

![Quests tab with started tags from the game log](docs/screenshots/quests.jpg)

### Maps
- A shared map for every location, with quest spots for the quests you pick.
- Extracts drawn on every lined-up map with an exit-sign icon (toggle with **Extracts**).
- **Your extracts only:** screenshot the in-raid extract list and the map shows just the ones you have. With squadmates in the same raid, **green** means everyone has it and **yellow** means only some of you do.
- **Live positions:** press Print Screen in raid and your dot, with the direction you face, appears on the squad's map.
- Full-screen map that always fits the screen, plus a floating map that stays on top of the game.
- Floors for Factory, Labs, Interchange, Reserve, Shoreline, Icebreaker and Streets: the map follows the floor you're on.
- Click a quest marker for a pop-up with the objective, any key you need and a wiki link.
- When a raid starts loading, the app opens that map full screen; when it ends, the Stash tab opens.
- Map layers you can toggle: extracts and transits (together), boss spawns (click a boss for its spawn chance), power switches, hazards and the most valuable keys on the map.
- Areas where a quest wants kills are outlined in red with stripes and say who to kill (PMC, Scav, Rogue…). Extracts a quest asks you to leave through are ringed and numbered.
- Plan your raid on the **Quests** tab: press **Plan** on quests and they collect in the raid plan beside the list, with what to bring (items to plant or stash, markers and keys). The map shows your planned quests numbered, and your squad's planned quests as faint marks.
- The raid plan also lists **equipment needed** for planned quests: the weapon or caliber, weapon parts and what to wear (or not wear).
- Finished quests leave the raid plan by themselves; a planned quest's map marker also has **Remove from plan**.
- Quest cards say **Unmarked** or **Partly marked** when the map doesn't show all of a quest's spots yet.
- Click an extract for a line from your last position, its distance and what it needs (power, a key, paying…).
- **Compass** in the corner of every map, pointing north.
- **Wiki pictures in quest markers:** click a quest marker and its pictures from the wiki's guide show right in the popup (the ones matching that objective first). Click one to see it full size.
- Following your position zooms right in on the building you're in, so it fills the map.
- **Squad markers:** press **Drop a marker**, click the map and add a note (Loot, Danger, Meet here…). Your squad sees it for 6 hours; remove your own with ×.
- **Spectating:** after you die in a squad, press Print Screen while watching a squadmate and their marker moves to where they are (the app reads their name, bottom left). Someone not in the app gets a squad marker with their name. Your name in the app should match your in-game name.
- Tracking your position only zooms in where the map has another floor for that spot.
- **My keys:** press **Pick my keys**, tick the keys you have, and every door they open shows on the map in green (keycards keep their colour with a green ring). Your keys are remembered for every map.
- **Reserve chess pieces:** a toggleable layer marking the buildings named after chess pieces (king, queen, rook, and the white and black bishops, knights and pawns).
- **Death markers:** press Print Screen as the screen fades when you die. If you weren't near an extract, the spot gets a red ✕ after the raid (with Undo; yours only, on this computer).

![Full-screen map with a quest marker pop-up](docs/screenshots/map.jpg)

### Stash helper (beta)

Stash reading is in beta: it doesn't catch every item correctly yet, so check what it finds.
- **Single item:** hover an item and press **Alt+Shift+I**. A small card shows its name, what it sells for and the price per slot, coloured by where: green or purple to keep, blue for the flea, yellow for a trader. The Stash tab opens on the item with the full details, and every check goes in its Lookup log. On a second monitor? Turn the card off in Settings → Stash helper and just look at the app.
- **Stash overlay (BETA):** press **Alt+Shift+O** with your stash open: it reads the screen once and every item gets a coloured box with its value per slot. Press **O** to hide it. Needs borderless windowed mode.
- **Item details tab:** your item lookups and everything the last stash overlay read, grouped with values; click any item for the full details.
- **In raid:** the card shows just the best price and price per slot, with a star when something needs the item now and an hourglass when something will later. Ammo shows its tier per armor class.
- **In-raid mode:** the Stash tab marks what to take from a body or container and what to drop from your bags.
- Screenshots with your inventory open go to the Stash tab automatically.
- **Whole stash:** the **Stash** tab reads a screenshot of your stash or an open container and outlines every item: keep in green for quests or purple for the hideout (both when both need it), blue flea, yellow trader. Only as many as you still need are marked keep.
- **Report wrong scan:** if a stash scan comes out wrong, say what's wrong and send it; the screenshot and what was read are saved privately so it can be fixed.
- PvE or PvP prices from Tarkov.dev, refreshed every hour.
- **Item lookup:** search any item on the Stash tab, or press Alt+Shift+I in game, for flea prices and fees, every trader's offer, what still needs it, and your recent checks.
- **Containers:** tag a container in game TB1, TB2… with what it's for (TB2 - Quests, TB1 - Hideout) and screenshot it open; the app reads it even if the window covers the menu tabs. Each item is checked against what quests and the hideout still need: what belongs, what to move to the other container, and what's extra. Stored items count toward those needs, and when a quest is completed you're offered to take its items out.
- **Money:** your roubles, euros and dollars, read from any screenshot of your character or a trader.
- Labels are read cell by cell, and items whose label can't be read are found by matching their picture against items already found. The time each read takes is shown.

![Stash tab outlining items to keep, flea or sell to traders](docs/screenshots/stash.jpg)

![Item lookup on the Stash tab](docs/screenshots/item.jpg)

### Ammo
- Pick a caliber to see each round's tier against armor classes 1–6, its stats and price.
- Damage-per-hit chart against each armor class, and shots to kill on the head, chest, stomach, legs and arms against the armor class you picked (an estimate from the community's armor formulas).
- **Flea, Craft and Barter columns:** the lowest flea price right now (or *not on flea* for banned rounds), which hideout station and level can craft it, and which trader and loyalty level barter it.
- **How to get it:** for the selected round, every craft and barter with what it takes and roughly what that costs per round at current flea prices.

![Ammo tab with tiers, damage chart and shots to kill](docs/screenshots/ammo.jpg)

### Guns
- A tier list (S to D) for each type of gun: assault rifles, carbines, SMGs, machine guns, marksman rifles, bolt-action rifles, shotguns, pistols and revolvers.
- Each gun is scored against the others of its type on the best ammo its caliber can fire, the recoil and ergonomics of its default build, and its fire rate. The weights suit the type (ammo counts most for bolt-action rifles, recoil and fire rate more for rifles and SMGs).
- Click a gun for its breakdown and best round (with a link to the Ammo tab). A sortable table shows caliber, best ammo, fire rate, recoil, ergonomics and flea price.
- Worked out from Tarkov.dev's stats, so it keeps up with every patch.
- **Builds:** take a screenshot of a modded gun's inspect window (right-click the gun → Inspect) and the app reads the gun and every attachment off it. It checks them against the ergonomics and recoil on the screenshot, so look-alike parts get sorted out. You get the build's stats and a **shopping list** with the cheapest place to buy each part (the flea or a trader, going by your loyalty levels), and you can save builds. You can also build one by hand.

### Kappa items
- Every item the Collector quest asks for, with its picture and a progress bar and counts of handed in, found and still to find, plus how many Kappa-required quests you've done.
- Mark an item **Found** when it's in your stash, and **Hand in** when you give it to Fence. Handing in ticks the quest objective, the same as on the Quests page, so your squad sees it.
- Each item shows which squadmates still need it, so you know who to pass spare finds to. Filter by still to find, found, handed in or all, and search by name.

### Cultist Circle and Scav Case
- Every Cultist Circle value tier with its timer and rewards, from under ₽25,000 (2 h) up to ₽400,000+ (25% chance of an item you still need, done in 6 h).
- **Sacrifice calculator:** add up to 5 items and see their total base value, which tier and timer you hit, what they cost on the flea, and the cheapest single item that gets you to 400,000. It warns you if an item is still needed for a quest or the hideout. There's a Sacred Amulet (+15%) switch too.
- **Aim for any tier:** pick the tier you're after (₽25,000 up to ₽400,000) and the calculator and cheapest stacks work towards it.
- **Quantities:** add an item, then use **+** and **−** to change how many (up to 5 in all).
- **Cheapest ways to reach your tier:** stacks of one item ranked by flea cost, leaving out anything you still need.
- **Unique sacrifices:** every fixed recipe (figurines, LEDX, Bitcoin, Kappa and more) with its reward, timer, and whether it works once or can be repeated. Search them, and load one into the calculator. The calculator tells you when your items make a unique sacrifice.
- **Scav Case:** each thing you can put in (2,500 ₽, 15,000 ₽, 95,000 ₽, moonshine, Intelligence folder), with its cost right now, timer, number of items and the kind of loot it leans towards, plus which to run for keys, gear or profit.

### Hideout and traders
- Hideout station levels fill in from screenshots of the Hideout screen (or set them by hand), so "keep" only counts upgrades you still need.
- Pick your game edition in Settings for your starting stash level.
- Screenshot the Traders screen and your standing and loyalty level fill in for each trader. On a trader's Tasks tab the list's colours mark quests started (yellow) or completed (blue).
- **Read past screenshots** in Settings goes back through the last 7 days of screenshots for quest progress only (location and stash screenshots are skipped).

![Hideout tab with station cards and requirements](docs/screenshots/hideout.jpg)

### Housekeeping
- Optional clean-up deletes Tarkov screenshots older than 1, 3 or 7 days.
- Updates download by themselves; an **Update** button by the version number restarts into the new one.
- The app only reads the game's screen, screenshots and logs. It never touches the game's files or memory.

## Settings

![Settings, including keybinds and game folders](docs/screenshots/settings.jpg)

**Startup:** turn on *Start with Windows, in the tray* and *Open the board when Tarkov starts*, and the app waits in the tray and opens as soon as the game starts. Closing the window then keeps it in the tray; use the tray icon's **Quit** to close it fully.

## Setting up your Screenshots folder
The app reads your position, extracts, quests and stash from the screenshots Tarkov saves. It finds the folder by itself: it asks Windows where your Documents really are (OneDrive included) and looks around your user folder, then uses the one with the newest screenshots. To pick a different one, press **Find it for me** in **Settings → Game folders**: it lists every Screenshots folder it finds (how many screenshots, newest one) with **Use this** to switch.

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
| **Alt+Shift+I** | Stash helper card for the item under the cursor |
| **Alt+Shift+O** | Stash overlay: read the stash once and colour every item (beta); **O** hides it |
| **F11** | Full screen on or off (the app opens full screen) |

### In game (the app watches your Screenshots folder)
| Keys | What it does |
| --- | --- |
| **Print Screen** in raid | Shares your position with the squad |
| **Print Screen** as you die | Marks where you died (not when you're at an extract) |
| Double-press **O**, then **Print Screen** | Reads your available extracts |
| **Print Screen** on the Traders screen | Updates trader standings and loyalty levels |
| **Print Screen** on a quest's page (Traders → Tasks) | Ticks the quest if it says completed |
| **Print Screen** on the Hideout screen | Updates station levels from the bar along the bottom (scroll it and repeat for the rest) |
| **Print Screen** on your stash | Ready for the **Stash** tab |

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

Tip: run the game in **Borderless windowed** mode so the floating map and stash card can show on top of it.
