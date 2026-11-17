// Notch mode: while the main window is minimized or hidden to tray, a small island at the top
// center of the screen shows what is playing and expands on hover into a mini player.
const { BrowserWindow, ipcMain, screen } = require('electron');
const path = require('path');

// The window is sized for the expanded card; everything outside the island is transparent and click-through.
const WIDTH = 440;
const HEIGHT = 190;
const COMMANDS = new Set(['toggle', 'next', 'prev']);
const VOLUME = { 'volume-up': 'volume-up', 'volume-down': 'volume-down' };
// Hover zones in window coordinates (the island is centered at the top). Closed covers the widest pill.
const CLOSED_ZONE = { w: 372, h: 44 };
const OPEN_ZONE = { w: 420, h: 168 };
const POLL_MS = 30;
// Making the window clickable restyles it on Windows and drops a frame or two. It happens first, and the expand
// animation starts this much later, so the island is still at rest during the restyle and a fast click still lands.
const OPEN_AFTER_MS = 50;
// On a track change while the app is in the background, the card opens for a moment (renderer closes it at 3.2 s).
const PEEK_MS = 3600;
const PEEK_CARD_MS = 3200;

function createNotch(getMainWindow) {
  let win = null;
  let enabled = true;
  let lastState = null;
  let lastLyrics = [];
  let hoverTimer = null;
  let clickTimer = null;
  let peekTimer = null;
  let displayId = null;
  let over = false;
  // true once the renderer was told the cursor is over the island (the open is delayed by OPEN_AFTER_MS)
  let hoverSent = false;
  // while a peek has the card open, the whole card counts as hover area so its buttons work
  let peekOpenUntil = 0;
  // shown only for a track-change peek while the main window is open but not focused; hidden again afterwards
  let peekOnly = false;

  function ensureWindow() {
    if (win && !win.isDestroyed()) return win;
    win = new BrowserWindow({
      width: WIDTH,
      height: HEIGHT,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      focusable: false,
      hasShadow: false,
      alwaysOnTop: true,
      show: false,
      webPreferences: {
        preload: path.join(__dirname, 'notch-preload.js'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        // an always-on-top window the user is not focused on must still run its close timer and animation
        backgroundThrottling: false
      }
    });
    win.setAlwaysOnTop(true, 'screen-saver');
    win.setIgnoreMouseEvents(true);
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.webContents.on('did-finish-load', () => {
      if (lastState) win.webContents.send('notch-state', lastState);
      win.webContents.send('notch-lyrics', lastLyrics);
    });
    win.on('closed', () => { win = null; });
    win.loadFile(path.join(__dirname, '../renderer/notch.html'));
    return win;
  }

  function placeOnDisplay() {
    const main = getMainWindow();
    const display = main && !main.isDestroyed()
      ? screen.getDisplayMatching(main.getNormalBounds())
      : screen.getPrimaryDisplay();
    displayId = display.id;
    const { x, y, width } = display.bounds;
    win.setBounds({ x: Math.round(x + (width - WIDTH) / 2), y, width: WIDTH, height: HEIGHT });
  }

  function show() {
    if (!enabled || !lastState || !lastState.title) return;
    peekOnly = false;
    peekOpenUntil = 0;
    clearTimeout(peekTimer);
    ensureWindow();
    placeOnDisplay();
    over = false;
    hoverSent = false;
    win.setIgnoreMouseEvents(true);
    if (!win.webContents.isLoading()) win.webContents.send('notch-hover', false);
    win.showInactive();
    if (!win.webContents.isLoading()) win.webContents.send('notch-shown');
    // Forwarded mouse events reach a click-through window late on Windows, so the cursor is polled here instead.
    clearInterval(hoverTimer);
    hoverTimer = setInterval(pollCursor, POLL_MS);
  }

  function pollCursor() {
    if (!win || win.isDestroyed() || !win.isVisible()) return;
    const p = screen.getCursorScreenPoint();
    const b = win.getBounds();
    const zone = over || Date.now() < peekOpenUntil ? OPEN_ZONE : CLOSED_ZONE;
    const x = p.x - b.x - (b.width - zone.w) / 2;
    const y = p.y - b.y;
    // with a monitor stacked above, its bottom rows can map onto y = 0 of this one; only this display's cursor counts
    const inside = screen.getDisplayNearestPoint(p).id === displayId
      && x >= 0 && x <= zone.w && y >= 1 && y <= zone.h;
    if (inside === over) return;
    over = inside;
    clearTimeout(clickTimer);
    if (inside) {
      win.setIgnoreMouseEvents(false);
      clickTimer = setTimeout(() => {
        if (!over || !win || win.isDestroyed()) return;
        hoverSent = true;
        clearTimeout(peekTimer);
        peekOpenUntil = 0;
        win.webContents.send('notch-hover', true);
      }, OPEN_AFTER_MS);
    } else {
      win.setIgnoreMouseEvents(true);
      // a cursor that only brushed the strip never opened anything, so a running peek is left alone
      if (!hoverSent) return;
      hoverSent = false;
      win.webContents.send('notch-hover', false);
      // a peek the user hovered ends once the card has closed
      if (peekOnly) peekTimer = setTimeout(endPeek, 400);
    }
  }

  function endPeek() {
    if (peekOnly && !over) hide();
  }

  // Track changed: open the card briefly unless the user is looking at the app itself.
  function peek() {
    if (!enabled || !lastState || !lastState.title) return;
    const main = getMainWindow();
    if (!main || main.isDestroyed()) return;
    const background = main.isMinimized() || !main.isVisible();
    if (!background && main.isFocused()) return;
    const visible = win && !win.isDestroyed() && win.isVisible();
    if (!visible) {
      if (background) return; // minimized/hidden always goes through show(); nothing to peek on
      show();
      peekOnly = true;
    }
    if (!win || win.isDestroyed()) return;
    win.webContents.send('notch-peek');
    peekOpenUntil = Date.now() + PEEK_CARD_MS;
    if (peekOnly) {
      clearTimeout(peekTimer);
      peekTimer = setTimeout(endPeek, PEEK_MS);
    }
  }

  function hide() {
    clearInterval(hoverTimer);
    clearTimeout(clickTimer);
    clearTimeout(peekTimer);
    hoverTimer = null;
    peekOnly = false;
    peekOpenUntil = 0;
    over = false;
    hoverSent = false;
    if (win && !win.isDestroyed() && win.isVisible()) win.hide();
  }

  function destroy() {
    hide();
    if (win && !win.isDestroyed()) win.destroy();
    win = null;
  }

  const fromMain = (e) => {
    const main = getMainWindow();
    return main && !main.isDestroyed() && e.sender === main.webContents;
  };
  const fromNotch = (e) => win && !win.isDestroyed() && e.sender === win.webContents;

  ipcMain.removeAllListeners('notch-state');
  ipcMain.on('notch-state', (e, state) => {
    if (!fromMain(e) || !state || typeof state !== 'object') return;
    const prev = lastState;
    lastState = state;
    // load the page while the app is still open, so minimizing shows the notch at once
    if (enabled && state.title) ensureWindow();
    if (win && !win.isDestroyed()) win.webContents.send('notch-state', state);
    if (!state.title) { hide(); return; }
    const changed = prev && prev.title && (prev.title !== state.title || prev.artist !== state.artist);
    if (changed) peek();
  });

  ipcMain.removeAllListeners('notch-lyrics');
  ipcMain.on('notch-lyrics', (e, lines) => {
    if (!fromMain(e) || !Array.isArray(lines)) return;
    lastLyrics = lines.slice(0, 2000);
    if (win && !win.isDestroyed()) win.webContents.send('notch-lyrics', lastLyrics);
  });

  ipcMain.removeAllListeners('notch-enabled');
  ipcMain.on('notch-enabled', (e, value) => {
    if (!fromMain(e)) return;
    enabled = !!value;
    if (!enabled) hide();
  });

  ipcMain.removeAllListeners('notch-command');
  ipcMain.on('notch-command', (e, cmd) => {
    if (!fromNotch(e)) return;
    const main = getMainWindow();
    if (!main || main.isDestroyed()) return;
    if (cmd === 'open') {
      if (main.isMinimized()) main.restore();
      main.show();
      main.focus();
    } else if (COMMANDS.has(cmd)) {
      main.webContents.send('media-command', cmd);
    } else if (Object.prototype.hasOwnProperty.call(VOLUME, cmd)) {
      main.webContents.send('media-control', VOLUME[cmd]);
    }
  });

  // Seek target as a fraction of the track, so the notch never needs the exact duration the player uses.
  ipcMain.removeAllListeners('notch-seek');
  ipcMain.on('notch-seek', (e, ratio) => {
    if (!fromNotch(e)) return;
    const r = Number(ratio);
    if (!Number.isFinite(r)) return;
    const main = getMainWindow();
    if (main && !main.isDestroyed()) main.webContents.send('media-seek', Math.min(1, Math.max(0, r)));
  });

  return { show, hide, destroy };
}

module.exports = { createNotch };
