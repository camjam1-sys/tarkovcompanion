// Stand-in for the desktop app's computer-side features (window.squadNative) for the README screenshots.
window.squadNative = {
  platform: 'win32', readdir: async () => [], stat: async () => ({}), exists: async () => false, readText: async () => '', installReg: async () => '',
  ttFetch: async () => '', isOverlay: async () => false, setOverlay: async () => false, show: async () => {}, hide: async () => {}, place: async () => ({}),
  registerHotkey: async () => true, notify: async () => {}, setIcon: async () => true, extracts: async () => ({}), mapData: async () => ({}),
  version: async () => '1.0.35', quit: async () => {}, onUpdate: () => {}, updateGet: async () => null,
  stashData: async () => window.__items, stashHotkey: async () => 'Alt+Shift+I', stashSetHotkey: async (k) => ({ ok: true, key: k }),
  stashShow: async () => {}, onStashScan: () => {}, stashScanShot: async () => window.__scan,
  startupGet: async () => ({ autoStart: true, openWithGame: true, packaged: true, gameUp: false }), startupSet: async (o) => o, onGame: () => {},
};
