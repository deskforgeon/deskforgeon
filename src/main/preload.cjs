const { contextBridge, ipcRenderer, webUtils } = require('electron');
contextBridge.exposeInMainWorld('dfg', {
  locales: ipcRenderer.sendSync('locales'), // 一次拿齐，界面换语言时不用再要
  call: (name, arg) => ipcRenderer.invoke('call', name, arg),
  drop: (files, to) => ipcRenderer.invoke('drop', files.map((f) => webUtils.getPathForFile(f)), to), // 从外面拖进来的文件：路径只在这里取，界面只能交出真的拖进来的 File，报不了路径
  on: (f) => ipcRenderer.on('push', (_e, m) => f(m)),
});
