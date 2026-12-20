const {contextBridge, ipcRenderer} = require('electron')
contextBridge.exposeInMainWorld('fixture', {
  rate: value => ipcRenderer.invoke('rate', value),
  resize: (width,height) => ipcRenderer.invoke('fixture-resize',width,height),
  pointer: (type, x, y) => ipcRenderer.invoke('pointer', type, x, y),
  frame: (name, stats) => ipcRenderer.invoke('frame', name, stats),
  done: (error) => ipcRenderer.send('done', error)
})
