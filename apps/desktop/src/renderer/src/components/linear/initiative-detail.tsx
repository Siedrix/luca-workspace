import { Rocket } from 'lucide-react'
import { Markdown } from '@/components/markdown'
import {
  Alert,
  HealthIcon,
  Loading,
  PriorityLabel,
  Progress,
  ProjectStatusLabel,
  Property,
  StatusLabel,
  TeamBadge,
  UserLabel,
  Avatar
} from '@/components/linear/bits'
import {
  DetailBody,
  DetailHeader,
  SectionTitle,
  type Crumb
} from '@/components/linear/detail-shell'
import { cn } from '@/lib/utils'
import { formatTarget } from '@/lib/linear'
import { useLinearRecord } from '@/hooks/use-linear-record'
import type { LinearProject } from '../../../../shared/types'

const fetchInitiative = (id: string): ReturnType<typeof window.api.getLinearInitiative> =>
  window.api.getLinearInitiative(id)

/** One initiative: its description and the projects under it. */
export function InitiativeDetail({
  id,
  onBack,
  onOpenProject
}: {
  id: string
  onBack: () => void
  onOpenProject: (
    project: { id: string; name: string },
    initiative: { id: string; name: string }
  ) => void
}): React.JSX.Element {
  const { data, error, loading, reload } = useLinearRecord(id, fetchInitiative)

  const crumbs: Crumb[] = [{ label: 'Initiatives', onClick: onBack }, { label: data?.name ?? '…' }]
  const projects = data?.projects ?? []
  const done = projects.filter((p) => p.status?.type === 'completed').length
  const counted = projects.filter((p) => p.status?.type !== 'canceled').length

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
                <StatusLabel status={data.status} />
              </Property>
              <Property label="Priority">
                <PriorityLabel priority={data.priority} />
              </Property>
              <Property label="Owner">
                <UserLabel user={data.owner} />
              </Property>
              <Property label="Lead team">
                {data.leadTeam ? (
                  <span className="flex items-center gap-1.5">
                    <TeamBadge team={data.leadTeam} />
                    {data.leadTeam.name}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </Property>
              <Property label="Target">{formatTarget(data.targetDate)}</Property>
              <Property label="Health">
                <HealthIcon health={data.health} withLabel />
              </Property>
              <Property label="Projects">
                <span className="tabular-nums">
                  {done} / {counted} done
                </span>
              </Property>
            </div>
          }
        >
          <header className="flex flex-col gap-2">
            <Rocket className="size-6" style={{ color: data.color ?? undefined }} aria-hidden />
            <h1 className="text-2xl font-semibold tracking-tight">{data.name}</h1>
            {data.description && <p className="text-muted-foreground">{data.description}</p>}
          </header>

          {data.content?.trim() && <Markdown>{data.content}</Markdown>}

          <section className="flex flex-col gap-2">
            <SectionTitle>Projects · {projects.length}</SectionTitle>
            {projects.length === 0 ? (
              <p className="text-sm text-muted-foreground">No projects in this initiative yet.</p>
            ) : (
              <ProjectTable
                projects={projects}
                onOpen={(p) => onOpenProject(p, { id: data.id, name: data.name })}
              />
            )}
          </section>
        </DetailBody>
      )}
    </div>
  )
}

function ProjectTable({
  projects,
  onOpen
}: {
  projects: LinearProject[]
  onOpen: (project: LinearProject) => void
}): React.JSX.Element {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[720px] table-fixed border-separate border-spacing-0 text-sm">
        <colgroup>
          <col />
          <col className="w-36" />
          <col className="w-14" />
          <col className="w-14" />
          <col className="w-28" />
          <col className="w-20" />
        </colgroup>
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            {['Name', 'Status', 'Health', 'Lead', 'Target', 'Progress'].map((h) => (
              <th key={h} className="pr-3 pb-2 font-normal first:pl-2">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {projects.map((p) => {
            const canceled = p.status?.type === 'canceled'
            return (
              <tr
                key={p.id}
                tabIndex={0}
                onClick={() => onOpen(p)}
                onKeyDown={(e) => e.key === 'Enter' && onOpen(p)}
                className={cn(
                  'cursor-pointer outline-none hover:bg-muted/40 focus-visible:bg-muted/60',
                  canceled && 'text-muted-foreground'
                )}
              >
                <td className="border-t py-2.5 pr-3 pl-2">
                  <div className="flex items-center gap-2.5">
                    <ProjectStatusLabel status={p.status} iconOnly />
                    <div className="min-w-0 flex-1">
                      <p className={cn('truncate font-medium', canceled && 'line-through')}>
                        {p.name}
                      </p>
                      {p.description && (
                        <p className="truncate text-xs text-muted-foreground">{p.description}</p>
                      )}
                    </div>
                  </div>
                </td>
                <td className="border-t py-2.5 pr-3">
                  <ProjectStatusLabel status={p.status} />
                </td>
                <td className="border-t py-2.5 pr-3">
                  <HealthIcon health={p.health} />
                </td>
                <td className="border-t py-2.5 pr-3">
                  {p.lead ? (
                    <Avatar user={p.lead} />
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </td>
                <td
                  className={cn('border-t py-2.5 pr-3', !p.targetDate && 'text-muted-foreground')}
                >
                  {formatTarget(p.targetDate)}
                </td>
                <td className="border-t py-2.5 pr-3">
                  <Progress value={p.progress} />
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
