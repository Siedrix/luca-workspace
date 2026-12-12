import { Hexagon } from 'lucide-react'
import { Markdown } from '@/components/markdown'
import { formatTarget } from '@/lib/linear'
import { useLinearRecord } from '@/hooks/use-linear-record'
import {
  Alert,
  HealthIcon,
  Loading,
  PriorityLabel,
  Progress,
  ProjectStatusLabel,
  Property,
  TeamBadge,
  UserLabel
} from '@/components/linear/bits'
import {
  DetailBody,
  DetailHeader,
  SectionTitle,
  type Crumb
} from '@/components/linear/detail-shell'
import { GroupedIssueList } from '@/components/linear/issue-list'
import { relativeTime } from '@/lib/time'

const fetchProject = (id: string): ReturnType<typeof window.api.getLinearProject> =>
  window.api.getLinearProject(id)

/** "12 / 30 done": completed issues out of those not canceled. */
function issueCount(issues: { state: { type: string } }[]): string {
  const live = issues.filter((i) => i.state.type !== 'canceled')
  const done = live.filter((i) => i.state.type === 'completed').length
  return `${done} / ${live.length} done`
}

/** One project: its full description, milestones, issues and latest update. */
export function ProjectDetail({
  id,
  name,
  initiative,
  onBack,
  onHome,
  onOpenInitiative
}: {
  id: string
  /** Shown in the breadcrumb until the project loads. */
  name: string
  /** The initiative it was opened from, for the breadcrumb. */
  initiative: { id: string; name: string } | null
  onBack: () => void
  onHome: () => void
  onOpenInitiative: (id: string) => void
}): React.JSX.Element {
  const { data, error, loading, reload } = useLinearRecord(id, fetchProject)

  const crumbs: Crumb[] = [
    { label: 'Initiatives', onClick: onHome },
    ...(initiative ? [{ label: initiative.name, onClick: onBack }] : []),
    { label: data?.name ?? name }
  ]

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <DetailHeader
        crumbs={crumbs}
        onBack={onBack}
        url={data?.url ?? null}
        loading={loading}
        onReload={reload}
      />
      {error && (
        <div className="px-8 pt-4">
          <Alert>{error}</Alert>
        </div>
      )}
      {!data ? (
        loading && <Loading />
      ) : (
        <DetailBody
          aside={
            <div className="flex flex-col">
              <Property label="Status">
                <ProjectStatusLabel status={data.status} />
              </Property>
              <Property label="Priority">
                <PriorityLabel priority={data.priority} />
              </Property>
              <Property label="Lead">
                <UserLabel user={data.lead} />
              </Property>
              <Property label="Health">
                <HealthIcon health={data.health} withLabel />
              </Property>
              <Property label="Progress">
                <Progress value={data.progress} />
              </Property>
              <Property label="Issues">
                <span className="tabular-nums">
                  {issueCount(data.issues)}
                  {data.issuesTruncated && '+'}
                </span>
              </Property>
              <Property label="Start">{formatTarget(data.startDate)}</Property>
              <Property label="Target">{formatTarget(data.targetDate)}</Property>
              <Property label="Teams">
                {data.teams.length ? (
                  <span className="flex flex-wrap gap-x-3 gap-y-1">
                    {data.teams.map((t) => (
                      <span key={t.id} className="flex items-center gap-1.5">
                        <TeamBadge team={t} />
                        {t.key}
                      </span>
                    ))}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </Property>
              {data.initiatives.length > 0 && (
                <Property label="Initiatives">
                  <span className="flex flex-col items-start gap-1">
                    {data.initiatives.map((i) => (
                      <button
                        key={i.id}
                        type="button"
                        onClick={() => onOpenInitiative(i.id)}
                        className="max-w-full truncate text-left hover:underline"
                      >
                        {i.name}
                      </button>
                    ))}
                  </span>
                </Property>
              )}
            </div>
          }
        >
          <header className="flex flex-col gap-2">
            <Hexagon className="size-6" style={{ color: data.color ?? undefined }} aria-hidden />
            <h1 className="text-2xl font-semibold tracking-tight">{data.name}</h1>
            {data.description && <p className="text-muted-foreground">{data.description}</p>}
          </header>

          {data.content?.trim() ? (
            <Markdown>{data.content}</Markdown>
          ) : (
            <p className="text-sm text-muted-foreground">This project has no description yet.</p>
          )}

          {data.milestones.length > 0 && (
            <section className="flex flex-col gap-2">
              <SectionTitle>Milestones · {data.milestones.length}</SectionTitle>
              <ul className="flex flex-col">
                {data.milestones.map((m) => (
                  <li key={m.id} className="flex items-center gap-3 border-t py-2.5 text-sm">
                    <span className="min-w-0 flex-1 truncate">{m.name}</span>
                    <span className="w-28 text-muted-foreground">{formatTarget(m.targetDate)}</span>
                    <span className="w-16">
                      <Progress value={m.progress} />
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-2">
            <SectionTitle>
              Issues · {data.issues.length}
              {data.issuesTruncated && '+'}
            </SectionTitle>
            <GroupedIssueList issues={data.issues} />
            {data.issuesTruncated && (
              <p className="text-sm text-muted-foreground">
                Showing the first 500 issues — open the project in Linear to see all.
              </p>
            )}
          </section>

          {data.lastUpdate && (
            <section className="flex flex-col gap-2">
              <SectionTitle>Latest update</SectionTitle>
              <div className="flex flex-col gap-3 rounded-xl p-4 ring-1 ring-foreground/10">
                <div className="flex items-center gap-2 text-sm">
                  <HealthIcon health={data.lastUpdate.health} withLabel />
                  <span className="text-muted-foreground">
                    · {data.lastUpdate.author ?? 'Someone'} ·{' '}
                    {relativeTime(data.lastUpdate.createdAt)}
                  </span>
                </div>
                <Markdown>{data.lastUpdate.body}</Markdown>
              </div>
            </section>
          )}
        </DetailBody>
      )}
    </div>
  )
}
