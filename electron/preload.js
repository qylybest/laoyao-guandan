// 在线更新给网页用的接口：下载在网页里做，写文件、验签名、换版本在主进程里做
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('laoyaoShell', {
  info: () => ipcRenderer.invoke('ota:info'),
  put: (version, file, data) => ipcRenderer.invoke('ota:put', version, file, data),
  commit: raw => ipcRenderer.invoke('ota:commit', raw),
  restart: () => ipcRenderer.invoke('ota:restart'),
  ready: () => ipcRenderer.invoke('ota:ready'),
  open: url => ipcRenderer.invoke('ota:open', url),
});
