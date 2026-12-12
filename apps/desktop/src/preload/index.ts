import { contextBridge, ipcRenderer, webUtils } from 'electron'
import { electronAPI } from '@electron-toolkit/preload'
import type {
  AppApi,
  Attention,
  AttentionOpen,
  BuilderTerminalEvent,
  PlannerEvent
} from '../shared/types'

const api: AppApi = {
  getSettings: () => ipcRenderer.invoke('settings:get'),
  pickFolder: () => ipcRenderer.invoke('workspace:pick-folder'),
  setWorkspacePath: (path) => ipcRenderer.invoke('settings:set-workspace', path),
  scanWorkspace: (path) => ipcRenderer.invoke('workspace:scan', path),
  listMissingOrgRepos: () => ipcRenderer.invoke('github:missing-repos'),
  cloneOrgRepo: (name) => ipcRenderer.invoke('github:clone-repo', name),
  readWorkspaceDb: () => ipcRenderer.invoke('db:read'),
  listSessions: () => ipcRenderer.invoke('sessions:list'),
  createSession: (input) => ipcRenderer.invoke('sessions:create', input),
  stepSessionPhase: (step) => ipcRenderer.invoke('sessions:step-phase', step),
  setSessionArchived: (id, archived) => ipcRenderer.invoke('sessions:set-archived', id, archived),
  startBuild: (input) => ipcRenderer.invoke('sessions:start-build', input),
  moveToBranch: (input) => ipcRenderer.invoke('sessions:move-to-branch', input),
  suggestBranchName: (sessionId) => ipcRenderer.invoke('sessions:suggest-branch', sessionId),
  checkoutSessionBranch: (sessionId) => ipcRenderer.invoke('sessions:checkout-branch', sessionId),
  branchStatus: (sessionId, fetch) =>
    ipcRenderer.invoke('sessions:branch-status', sessionId, fetch),
  openPullRequest: (sessionId) => ipcRenderer.invoke('sessions:open-pull-request', sessionId),
  pushToEnv: (sessionId, env) => ipcRenderer.invoke('sessions:push-to-env', sessionId, env),
  checkMerged: (sessionId) => ipcRenderer.invoke('sessions:check-merged', sessionId),
  pathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file)
    } catch {
      return ''
    }
  },
  pickAttachments: () => ipcRenderer.invoke('attachments:pick'),
  saveAttachments: (sessionId, paths) => ipcRenderer.invoke('attachments:save', sessionId, paths),
  stageBuilderAttachments: (sessionId, paths) =>
    ipcRenderer.invoke('attachments:stage-builder', sessionId, paths),
  sendPlannerMessage: (sessionId, text) => ipcRenderer.invoke('planner:send', sessionId, text),
  stopPlanner: (sessionId) => ipcRenderer.invoke('planner:stop', sessionId),
  runningPlanners: () => ipcRenderer.invoke('planner:running'),
  onPlannerEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, data: PlannerEvent): void => listener(data)
    ipcRenderer.on('planner:event', handler)
    return () => ipcRenderer.removeListener('planner:event', handler)
  },
  openBuilder: (sessionId, cols, rows) =>
    ipcRenderer.invoke('terminal:open', sessionId, cols, rows),
  writeBuilder: (sessionId, data) => ipcRenderer.send('terminal:write', sessionId, data),
  resizeBuilder: (sessionId, cols, rows) =>
    ipcRenderer.send('terminal:resize', sessionId, cols, rows),
  stopBuilder: (sessionId) => ipcRenderer.invoke('terminal:stop', sessionId),
  runningBuilders: () => ipcRenderer.invoke('terminal:running'),
  onBuilderEvent: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, data: BuilderTerminalEvent): void =>
      listener(data)
    ipcRenderer.on('terminal:event', handler)
    return () => ipcRenderer.removeListener('terminal:event', handler)
  },
  listAttention: () => ipcRenderer.invoke('attention:list'),
  setViewing: (sessionId) => ipcRenderer.send('attention:viewing', sessionId),
  onAttentionChanged: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, flags: Attention[]): void => listener(flags)
    ipcRenderer.on('attention:changed', handler)
    return () => ipcRenderer.removeListener('attention:changed', handler)
  },
  onAttentionOpen: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, target: AttentionOpen): void =>
      listener(target)
    ipcRenderer.on('attention:open', handler)
    return () => ipcRenderer.removeListener('attention:open', handler)
  },
  openPlan: (sessionId, path) => ipcRenderer.invoke('sessions:open-plan', sessionId, path),
  readPlan: (sessionId, path) => ipcRenderer.invoke('sessions:read-plan', sessionId, path),
  linearStatus: () => ipcRenderer.invoke('linear:status'),
  setLinearApiKey: (key) => ipcRenderer.invoke('linear:set-key', key),
  clearLinearApiKey: () => ipcRenderer.invoke('linear:clear-key'),
  listLinearTeams: () => ipcRenderer.invoke('linear:teams'),
  listLinearInitiatives: (query) => ipcRenderer.invoke('linear:initiatives', query),
  getLinearInitiative: (id) => ipcRenderer.invoke('linear:initiative', id),
  getLinearProject: (id) => ipcRenderer.invoke('linear:project', id),
  listDocs: () => ipcRenderer.invoke('docs:list'),
  readDoc: (path) => ipcRenderer.invoke('docs:read', path),
  watchDocs: () => ipcRenderer.invoke('docs:watch'),
  unwatchDocs: () => ipcRenderer.invoke('docs:unwatch'),
  onDocsChanged: (listener) => {
    const handler = (_event: Electron.IpcRendererEvent, paths: string[] | null): void =>
      listener(paths)
    ipcRenderer.on('docs:changed', handler)
    return () => ipcRenderer.removeListener('docs:changed', handler)
  },
  openDoc: (path) => ipcRenderer.invoke('docs:open', path),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  listLinearUsers: () => ipcRenderer.invoke('linear:users'),
  listOrgMembers: () => ipcRenderer.invoke('github:org-members'),
  getGitHubUser: (login) => ipcRenderer.invoke('github:user', login),
  listTeam: () => ipcRenderer.invoke('team:list'),
  addTeamMember: (input) => ipcRenderer.invoke('team:add', input),
  updateTeamMember: (id, input) => ipcRenderer.invoke('team:update', id, input),
  removeTeamMember: (id) => ipcRenderer.invoke('team:remove', id),
  readTeamActivity: (id) => ipcRenderer.invoke('team:activity', id),
  refreshTeamActivity: (id) => ipcRenderer.invoke('team:refresh', id)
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
