// Fails the build if the board page's script or the app's own files have a syntax error.
const fs = require('fs'), vm = require('vm');
let bad = 0;
for (const page of ['renderer/index.html', 'renderer/card.html']) {
  const html = fs.readFileSync(page, 'utf8');
  for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) { try { new vm.Script(m[1], { filename: page }); } catch (e) { console.error(page + ':', e.message); bad++; } }
}
for (const f of ['main.js', 'preload.js', 'stash.js', 'bosses.js', 'renderer/shim.js', 'renderer/stash-match.js', 'renderer/ballistics.js', 'renderer/buildopt.js']) { try { new vm.Script(fs.readFileSync(f, 'utf8'), { filename: f }); } catch (e) { console.error(f + ':', e.message); bad++; } }
for (const f of ['renderer/changelog.json', 'renderer/data/quests-extra.json']) { try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.error(f + ':', e.message); bad++; } }
if (bad) process.exit(1); else console.log('syntax ok');
