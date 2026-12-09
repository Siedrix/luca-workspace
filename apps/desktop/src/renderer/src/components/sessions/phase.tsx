import { GitMerge } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'
import type { SessionPhase } from '../../../../shared/types'

const PHASE_LABEL: Record<SessionPhase, string> = {
  planning: 'Planning',
  building: 'Building',
  moved: 'On branch'
}

const DOT: Record<SessionPhase, string> = {
  planning: 'bg-muted-foreground/60',
  building: 'bg-amber-500',
  moved: 'bg-emerald-500'
}

export function PhaseDot({ phase }: { phase: SessionPhase }): React.JSX.Element {
  return (
    <span
      className={cn('size-2 shrink-0 rounded-full', DOT[phase])}
      title={PHASE_LABEL[phase]}
      aria-label={PHASE_LABEL[phase]}
    />
  )
}

export function PhaseBadge({ phase }: { phase: SessionPhase }): React.JSX.Element {
  return (
    <Badge variant="outline" className="gap-1.5">
      <PhaseDot phase={phase} />
      {PHASE_LABEL[phase]}
    </Badge>
  )
}

/** The session's PR into main was merged on GitHub. Violet, like GitHub's merged state. */
export function MergedBadge({ mergedAt }: { mergedAt: string }): React.JSX.Element {
  return (
    <Badge
      variant="outline"
      className="gap-1.5 text-violet-500"
      title={`Merged into main ${new Date(mergedAt).toLocaleString()}`}
    >
      <GitMerge />
      Merged
    </Badge>
  )
}
