// The only bridge between the board page and this computer. Everything here is
// read-only file access, the window and the hotkey: the page cannot run programs.
const { contextBridge, ipcRenderer } = require('electron');
const call = (ch) => (...a) => ipcRenderer.invoke(ch, ...a);

contextBridge.exposeInMainWorld('squadNative', {
  platform: process.platform,
  version: call('app:version'),
  quit: call('app:quit'),
  readdir: call('fs:readdir'),
  stat: call('fs:stat'),
  exists: call('fs:exists'),
  readText: call('fs:readText'),
  installReg: call('eft:installReg'),
  ttFetch: call('tt:fetch'),
  isOverlay: call('win:isOverlay'),
  setOverlay: call('win:setOverlay'),
  show: call('win:show'),
  hide: call('win:hide'),
  place: call('win:place'),
  registerHotkey: call('hotkey:register'),
  notify: call('notify'),
  setIcon: call('icon:set'),
  extracts: call('tarkovdev:extracts'),
  // stash helper
  mapData: call('tarkovdev:mapdata'),
  stashData: call('stash:data'),
  stashShow: call('stash:show'),
  stashTest: call('stash:test'),
  stashHotkey: call('stash:hotkey'),
  stashSetHotkey: call('stash:setHotkey'),
  shotExtracts: call('shot:extracts'),
  shotMenu: call('shot:menu'),
  shotsInfo: call('shots:info'),
  shotsClean: call('shots:clean'),
  stashScanShot: call('stash:scanShot'),
  iconsGet: call('icons:get'),
  onStashScan: (cb) => ipcRenderer.on('stash:scan', (_e, d) => cb(d)),
  // the pop-up card window
  onUpdate: (cb) => ipcRenderer.on('update:state', (_e, d) => cb(d)),
  updateGet: call('update:get'),
  startupGet: call('startup:get'),
  setRaid: call('app:raid'),
  startupSet: call('startup:set'),
  onGame: (cb) => ipcRenderer.on('game:state', (_e, d) => cb(d)),
  updateInstall: call('update:install'),
  onCard: (cb) => ipcRenderer.on('card:data', (_e, d) => cb(d)),
  cardSize: call('card:size'),
});
