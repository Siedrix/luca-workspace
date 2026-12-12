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

/** The name the app shows for a member: their nickname, or their full name. */
export function memberLabel(member: { name: string; nickname?: string | null }): string {
  return member.nickname || member.name
}
