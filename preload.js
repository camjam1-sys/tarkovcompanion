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
});
