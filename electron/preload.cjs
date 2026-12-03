const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('promptDockDesktop', {
  isDesktop: true,
  getClipboardText: () => ipcRenderer.invoke('desktop:get-clipboard'),
  pasteToActiveWindow: (text) => ipcRenderer.invoke('desktop:paste-to-active', text),
  copyAndHide: (text) => ipcRenderer.invoke('desktop:copy-and-hide', text),
  hideWindow: () => ipcRenderer.invoke('desktop:hide-window'),
  getPinned: () => ipcRenderer.invoke('desktop:get-pinned'),
  setPinned: (pinned) => ipcRenderer.invoke('desktop:set-pinned', pinned),
  updateShortcut: (shortcut) => ipcRenderer.invoke('desktop:update-shortcut', shortcut),
  onSummoned: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('window:summoned', listener);
    return () => ipcRenderer.removeListener('window:summoned', listener);
  },
  onPinChanged: (callback) => {
    const listener = (_event, payload) => callback(payload);
    ipcRenderer.on('window:pin-changed', listener);
    return () => ipcRenderer.removeListener('window:pin-changed', listener);
  },
});
