import type { GitHubUser, LinearUser } from '../../../shared/types'

/** A GitHub user in the shape the Linear `Avatar` draws. */
export function githubAvatarUser(u: GitHubUser): LinearUser {
  return { id: u.login, name: u.name || u.login, displayName: u.login, avatarUrl: u.avatarUrl }
}

/** A copy of `record` without `key`. */
export function without<T>(record: Record<string, T>, key: string): Record<string, T> {
  const next = { ...record }
  delete next[key]
  return next
}
