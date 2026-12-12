import { join } from 'path'
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { clearFlag, listAttention, setViewing } from './attention'
import { removeHookFile, unwatchBuilderHooks } from './builder-hooks'
import { ensureWorkspaceDb, readWorkspaceDb } from './db'
import { checkMerged } from './merged'
import { loadSettings, saveSettings } from './settings'
import {
  docPathChecker,
  readPlan,
  runningPlanners,
  sendPlannerMessage,
  stopAllPlanners,
  stopPlanner
} from './planner'
import {
  createSession,
  getSession,
  listSessions,
  setSessionArchived,
  stepSessionPhase
} from './sessions'
import { isDirectory, scanWorkspace } from './workspace'
import { sessionKind } from '../shared/types'
import { listDocs, openDoc, readDoc, unwatchDocs, watchDocs } from './docs'
import { startBuild } from './build'
import { checkoutSessionBranch, moveToBranch } from './move'
import { suggestBranchName } from './branch-name'
import { openPullRequest, pushToEnv } from './qa'
import { cloneOrgRepo, getGitHubUser, listOrgMembers, missingOrgRepos } from './github'
import {
  addMember,
  listTeam,
  readMemberActivity,
  refreshMemberActivity,
  removeMember,
  updateMember
} from './team'
import { branchStatus } from './changes'
import { pickAttachmentFiles, saveAttachments, stageBuilderAttachments } from './attachments'
import {
  clearLinearApiKey,
  getLinearInitiative,
  getLinearProject,
  linearStatus,
  listLinearInitiatives,
  listLinearTeams,
  listLinearUsers,
  setLinearApiKey
} from './linear'
import {
  openBuilder,
  resizeBuilder,
  runningBuilders,
  stopAllBuilders,
  stopBuilder,
  writeBuilder
} from './terminal'

async function requireWorkspace(): Promise<string> {
  const { workspacePath } = await loadSettings()
  if (!workspacePath) throw new Error('No work folder has been chosen yet.')
  return workspacePath
}

export function registerIpcHandlers(): void {
  ipcMain.handle('settings:get', () => loadSettings())

  ipcMain.handle('workspace:pick-folder', async (event) => {
    const win = BrowserWindow.fromWebContents(event.sender)
    const options: Electron.OpenDialogOptions = {
      title: 'Choose your work folder',
      buttonLabel: 'Use this folder',
      properties: ['openDirectory', 'createDirectory']
    }
    const result = win
      ? await dialog.showOpenDialog(win, options)
      : await dialog.showOpenDialog(options)
    return result.canceled ? null : (result.filePaths[0] ?? null)
  })

  ipcMain.handle('attachments:pick', (event) =>
    pickAttachmentFiles(BrowserWindow.fromWebContents(event.sender))
  )

  ipcMain.handle('attachments:save', async (_event, sessionId, paths: unknown) => {
    if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string')) {
      throw new Error('Attachments must be a list of file paths.')
    }
    return saveAttachments(await requireWorkspace(), String(sessionId), paths)
  })

  ipcMain.handle('attachments:stage-builder', async (_event, sessionId, paths: unknown) => {
    if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string')) {
      throw new Error('Attachments must be a list of file paths.')
    }
    return stageBuilderAttachments(await requireWorkspace(), String(sessionId), paths)
  })

  ipcMain.handle('settings:set-workspace', async (_event, path: unknown) => {
    if (typeof path !== 'string' || !(await isDirectory(path))) {
      throw new Error('The selected work folder does not exist.')
    }
    // Create the database first, so a folder we can't write to is never saved as the workspace.
    try {
      await ensureWorkspaceDb(path)
    } catch (err) {
      const code = (err as NodeJS.ErrnoException).code
      if (code === 'EACCES' || code === 'EPERM' || code === 'EROFS') {
        throw new Error(
          "The app can't write to this folder. Choose a folder you have write access to.",
          { cause: err }
        )
      }
      throw err
    }
    // The docs watch belongs to the old folder; the Docs page starts a new one when it mounts.
    unwatchDocs()
    return saveSettings({ workspacePath: path })
  })

  ipcMain.handle('workspace:scan', async (_event, path: unknown) => {
    if (typeof path !== 'string' || !(await isDirectory(path))) {
      throw new Error('The work folder does not exist.')
    }
    return scanWorkspace(path)
  })

  ipcMain.handle('github:missing-repos', async () => missingOrgRepos(await requireWorkspace()))

  ipcMain.handle('github:clone-repo', async (_event, name) =>
    cloneOrgRepo(await requireWorkspace(), String(name))
  )

  ipcMain.handle('db:read', async () => readWorkspaceDb(await requireWorkspace()))

  ipcMain.handle('sessions:list', async () => listSessions(await requireWorkspace()))

  ipcMain.handle('sessions:create', async (_event, input) =>
    createSession(await requireWorkspace(), input)
  )

  ipcMain.handle('sessions:step-phase', async (_event, step) =>
    stepSessionPhase(await requireWorkspace(), step)
  )

  ipcMain.handle('sessions:set-archived', async (_event, id, archived) => {
    const session = await setSessionArchived(await requireWorkspace(), id, archived === true)
    if (session.archivedAt) {
      // Archived sessions are never flagged, and their builder won't run again.
      clearFlag(session.id)
      void removeHookFile(session.id).catch(() => undefined)
    }
    return session
  })

  ipcMain.handle('sessions:start-build', async (_event, input) => {
    const root = await requireWorkspace()
    // The planner may still be writing the plan; building from a half-written plan is a mistake.
    if (runningPlanners().includes(String(input?.sessionId))) {
      throw new Error('Wait for the planner to finish before building.')
    }
    return startBuild(root, input)
  })

  ipcMain.handle('sessions:move-to-branch', async (_event, input) =>
    moveToBranch(await requireWorkspace(), input)
  )
  ipcMain.handle('sessions:suggest-branch', async (_event, sessionId) =>
    suggestBranchName(await requireWorkspace(), String(sessionId))
  )
  ipcMain.handle('sessions:checkout-branch', async (_event, sessionId) =>
    checkoutSessionBranch(await requireWorkspace(), String(sessionId))
  )

  ipcMain.handle('sessions:branch-status', async (_event, sessionId, fetch) =>
    branchStatus(await requireWorkspace(), String(sessionId), fetch === true)
  )

  ipcMain.handle('sessions:open-pull-request', async (_event, sessionId) =>
    openPullRequest(await requireWorkspace(), String(sessionId))
  )

  ipcMain.handle('sessions:push-to-env', async (_event, sessionId, env) =>
    pushToEnv(await requireWorkspace(), String(sessionId), env)
  )

  ipcMain.handle('sessions:check-merged', async (_event, sessionId) =>
    checkMerged(await requireWorkspace(), sessionId ? String(sessionId) : undefined)
  )

  ipcMain.handle('terminal:open', async (_event, sessionId, cols, rows) =>
    openBuilder(await requireWorkspace(), String(sessionId), Number(cols), Number(rows))
  )
  ipcMain.on('terminal:write', (_event, sessionId, data) => writeBuilder(sessionId, data))
  ipcMain.on('terminal:resize', (_event, sessionId, cols, rows) =>
    resizeBuilder(sessionId, Number(cols), Number(rows))
  )
  ipcMain.handle('terminal:stop', (_event, sessionId) => stopBuilder(sessionId))
  ipcMain.handle('terminal:running', () => runningBuilders())

  ipcMain.handle('planner:send', async (_event, sessionId, text) =>
    sendPlannerMessage(await requireWorkspace(), sessionId, text)
  )

  ipcMain.handle('planner:stop', (_event, sessionId) => stopPlanner(String(sessionId)))

  ipcMain.handle('planner:running', () => runningPlanners())

  /**
   * The session's own plan (or main report for research), or another file when `path` is given.
   * Coding sessions may only reach docs/plans; research sessions anything under docs/ except
   * docs/plans and docs/attachments.
   */
  const planFor = async (
    sessionId: unknown,
    path: unknown
  ): Promise<{
    root: string
    plan: string | null
    research: boolean
    check: ReturnType<typeof docPathChecker>
  }> => {
    const root = await requireWorkspace()
    const session = await getSession(root, String(sessionId))
    if (!session) return { root, plan: null, research: false, check: () => null }
    const research = sessionKind(session) === 'research'
    const check = docPathChecker(session)
    const own = research ? session.docPaths?.[0] : session.planPath
    const wanted = typeof path === 'string' ? path : own
    // Only ever touch a file the checker accepts, whatever the record or caller says.
    return { root, plan: wanted ? check(root, wanted) : null, research, check }
  }

  ipcMain.handle('sessions:open-plan', async (_event, sessionId, path) => {
    const { root, plan, research } = await planFor(sessionId, path)
    if (!plan) throw new Error(`This session has no ${research ? 'document' : 'plan'} yet.`)
    const error = await shell.openPath(join(root, plan))
    if (error) throw new Error(error)
  })

  ipcMain.handle('sessions:read-plan', async (_event, sessionId, path) => {
    const { root, plan, check } = await planFor(sessionId, path)
    return plan ? readPlan(root, plan, check) : null
  })

  ipcMain.handle('attention:list', () => listAttention())
  ipcMain.on('attention:viewing', (_event, sessionId: unknown) => {
    if (sessionId === null || typeof sessionId === 'string') setViewing(sessionId)
  })

  ipcMain.handle('linear:status', () => linearStatus())
  ipcMain.handle('linear:set-key', (_event, key) => setLinearApiKey(key))
  ipcMain.handle('linear:clear-key', () => clearLinearApiKey())
  ipcMain.handle('linear:teams', () => listLinearTeams())
  ipcMain.handle('linear:initiatives', (_event, query) => listLinearInitiatives(query))
  ipcMain.handle('linear:initiative', (_event, id) => getLinearInitiative(id))
  ipcMain.handle('linear:project', (_event, id) => getLinearProject(id))
  ipcMain.handle('linear:users', () => listLinearUsers())

  ipcMain.handle('github:org-members', () => listOrgMembers())
  ipcMain.handle('github:user', (_event, login) => getGitHubUser(login))

  ipcMain.handle('team:list', async () => listTeam(await requireWorkspace()))
  ipcMain.handle('team:add', async (_event, input) => addMember(await requireWorkspace(), input))
  ipcMain.handle('team:update', async (_event, id, input) =>
    updateMember(await requireWorkspace(), id, input)
  )
  ipcMain.handle('team:remove', async (_event, id) => removeMember(await requireWorkspace(), id))
  ipcMain.handle('team:activity', async (_event, id) =>
    readMemberActivity(await requireWorkspace(), id)
  )
  ipcMain.handle('team:refresh', async (_event, id) =>
    refreshMemberActivity(await requireWorkspace(), id)
  )

  ipcMain.handle('docs:list', async () => listDocs(await requireWorkspace()))
  ipcMain.handle('docs:read', async (_event, path) => readDoc(await requireWorkspace(), path))
  ipcMain.handle('docs:open', async (_event, path) => openDoc(await requireWorkspace(), path))
  ipcMain.handle('docs:watch', async () => watchDocs(await requireWorkspace()))
  ipcMain.handle('docs:unwatch', () => unwatchDocs())

  ipcMain.handle('shell:open-external', async (_event, url: unknown) => {
    // Only web links; never let the renderer open files or custom schemes.
    if (typeof url !== 'string' || !/^https:\/\//.test(url)) throw new Error('Not a web link.')
    await shell.openExternal(url)
  })

  app.on('before-quit', () => {
    stopAllPlanners()
    stopAllBuilders()
    unwatchDocs()
    unwatchBuilderHooks()
  })
}
