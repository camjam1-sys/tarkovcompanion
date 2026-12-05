// Fails the build if the board page's script or the app's own files have a syntax error.
const fs = require('fs'), vm = require('vm');
let bad = 0;
const html = fs.readFileSync('renderer/index.html', 'utf8');
for (const m of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) { try { new vm.Script(m[1], { filename: 'renderer/index.html' }); } catch (e) { console.error('index.html:', e.message); bad++; } }
for (const f of ['main.js', 'preload.js', 'stash.js', 'renderer/shim.js', 'renderer/stash-match.js', 'renderer/ballistics.js']) { try { new vm.Script(fs.readFileSync(f, 'utf8'), { filename: f }); } catch (e) { console.error(f + ':', e.message); bad++; } }
for (const f of ['renderer/changelog.json']) { try { JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { console.error(f + ':', e.message); bad++; } }
if (bad) process.exit(1); else console.log('syntax ok');
