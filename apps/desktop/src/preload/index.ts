import { contextBridge, ipcRenderer } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type { AppApi, PlannerEvent } from '../shared/types'

const api: AppApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  pickFolder: () => ipcRenderer.invoke('workspace:pick-folder'),
  setWorkspacePath: (path) => ipcRenderer.invoke('settings:set-workspace', path),
  scanWorkspace: (path) => ipcRenderer.invoke('workspace:scan', path),
  readWorkspaceDb: () => ipcRenderer.invoke('db:read'),
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  createSession: (input) => ipcRenderer.invoke('sessions:create', input),
  stepSessionPhase: (step) => ipcRenderer.invoke('sessions:step-phase', step),
  setSessionArchived: (id, archived) => ipcRenderer.invoke('sessions:set-archived', id, archived),
  sendPlannerMessage: (sessionId, text) => ipcRenderer.invoke('planner:send', sessionId, text),
  stopPlanner: (sessionId) => ipcRenderer.invoke('planner:stop', sessionId),
  runningPlanners: () => ipcRenderer.invoke('planner:running'),
  onPlannerEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, data: PlannerEvent): void => listener(data)
    ipcRenderer.on('planner:event', handler)
    return () => ipcRenderer.removeListener('planner:event', handler)
  },
  openPlan: (sessionId, path) => ipcRenderer.invoke('sessions:open-plan', sessionId, path),
  readPlan: (sessionId, path) => ipcRenderer.invoke('sessions:read-plan', sessionId, path)
}

if (process.contextIsolated) {
  try {
    contextBridge.exposeInMainWorld('electron', electronAPI)
    contextBridge.exposeInMainWorld('api', api)
  } catch (error) {
    console.error(error)
  }
} else {
  // @ts-ignore (define in dts)
  window.electron = electronAPI
  // @ts-ignore (define in dts)
  window.api = api
}
