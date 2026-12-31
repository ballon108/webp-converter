import { contextBridge, ipcRenderer, webUtils } from 'electron'
import type { Api, ConvertEvent } from '../shared/types'

const api: Api = {
  addDropped: (files) =>
    ipcRenderer.invoke('images:add', files.map((f) => webUtils.getPathForFile(f)).filter(Boolean)),
  pickImages: () => ipcRenderer.invoke('images:pick'),
  removeImages: (ids) => ipcRenderer.invoke('images:remove', ids),
  getOutputDir: () => ipcRenderer.invoke('output:get'),
  chooseOutputDir: () => ipcRenderer.invoke('output:choose'),
  openOutputDir: () => ipcRenderer.invoke('output:open'),
  revealOutput: (id) => ipcRenderer.invoke('output:reveal', id),
  preview: (item, settings) => ipcRenderer.invoke('preview', item, settings),
  convert: (items, settings) => ipcRenderer.invoke('convert:start', items, settings),
  cancelConvert: () => ipcRenderer.invoke('convert:cancel'),
  onConvertEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, data: ConvertEvent) => listener(data)
    ipcRenderer.on('convert:event', handler)
    return () => ipcRenderer.removeListener('convert:event', handler)
  }
}

contextBridge.exposeInMainWorld('api', api)
