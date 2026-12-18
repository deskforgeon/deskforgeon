const { contextBridge, ipcRenderer } = require('electron');
contextBridge.exposeInMainWorld('dfg', {
  locales: ipcRenderer.sendSync('locales'), // 一次拿齐，界面换语言时不用再要
  call: (name, arg) => ipcRenderer.invoke('call', name, arg),
  on: (f) => ipcRenderer.on('push', (_e, m) => f(m)),
});
