# Tarkov Squad Board (desktop)

The squad board as a Windows app. Everyone signs in, and the squad shares quests, map marks and live positions over the cloud. It uses the same accounts and data as the Lovable website.

What the app does on its own:
- **Positions:** press Print Screen in raid and your dot appears on the squad's map. The app reads the Screenshots folder and knows which map you're on from the game log.
- **Quests:** finished quests tick themselves from the game's logs.
- **Floating map:** Settings → "Float the map over the game". It stays on top and doesn't steal focus from the game. The game must be in Borderless windowed mode.
- **Hotkey:** Alt+Shift+M shows or hides the board.
- **TarkovTracker (optional):** sync with your own token, entered in Settings.

## One-time setup: get the installer built (about 10 minutes)

GitHub builds the installer for free. You only do this once; after that, every change rebuilds it automatically, and installed apps update themselves.

1. Sign in at **github.com** (make a free account if you don't have one).
2. Top right **+** → **New repository**. Name it `tarkov-squad-board`, choose **Public**, tick **Add a README file**, then **Create repository**.
   Public lets your friends download the installer without a GitHub account, and lets the app update itself. Nothing secret is in this code.
3. On the repository page, choose **Add file → Upload files**. Drag in everything inside this folder (`main.js`, `preload.js`, `package.json`, `README.md`, and the `renderer`, `scripts`, `build`, `db` folders), then press **Commit changes**.
4. The build file sits in a hidden folder (`.github`), which drag-and-drop often skips. Add it by hand: **Add file → Create new file**, type the name `.github/workflows/build.yml`, paste in the contents of that file from this folder, then **Commit changes**.
5. Open the **Actions** tab. A build named "Build the Windows installer" starts by itself. It takes about 5–8 minutes; wait for the green tick.
6. Open **Releases** (right side of the repository page) and download `TarkovSquadBoard-Setup-1.0.N.exe`. Send this page's link to your squad.

## Installing (everyone)

1. Run the Setup file. Windows may say **"Windows protected your PC"** because the app isn't code-signed. Choose **More info → Run anyway**.
2. **Create an account.** The first account ever made becomes the squad admin (the only one who can edit Map Setup), so the board owner should sign up first.
3. Open **Settings → Desktop app** and check that the Logs and Screenshots folders were found. If not, paste their paths and press Save.
4. Moving over from the Claude board? On the Claude board's Settings, press "Copy my progress as JSON", then paste it under Backup in the app.

## Updating

Change files in the GitHub repository (or upload new ones). GitHub builds a new release, and everyone's app updates the next time it starts.

## Notes

- The app only reads the game's folders. It never changes or deletes your files, and it can't run programs.
- A TarkovTracker token stays on your computer. It is never sent to the squad's database.
- Live positions need the `positions` table on the squad server (`db/positions.sql`). It's being added through the Lovable project. Until then, sharing a position says "squad server not updated yet".
