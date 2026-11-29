import { useState } from 'react'
import { Check, SendHorizontal } from 'lucide-react'
import ReactMarkdown from 'react-markdown'
import { Button } from '@/components/ui/button'
import { formatAnswers, type PlannerQuestion } from '@/lib/questions'
import { cn } from '@/lib/utils'

const RECOMMENDED = /\s*\(recommended\)\s*$/i

/** Inline Markdown only (code, bold), for option descriptions. */
function Inline({ children }: { children: string }): React.JSX.Element {
  return (
    <ReactMarkdown
      allowedElements={['p', 'code', 'strong', 'em']}
      unwrapDisallowed
      components={{
        p: ({ children }) => <>{children}</>,
        code: ({ children }) => (
          <code className="rounded bg-muted px-1 py-px font-mono text-[0.9em]">{children}</code>
        )
      }}
    >
      {children}
    </ReactMarkdown>
  )
}

interface Answer {
  picked: string[]
  other: string
  /** The free-text answer is chosen (single select) or ticked (multi select). */
  useOther: boolean
}

const EMPTY: Answer = { picked: [], other: '', useOther: false }

function valuesOf(a: Answer): string[] {
  const other = a.useOther && a.other.trim() ? [a.other.trim()] : []
  return [...a.picked, ...other]
}

/**
 * The planner's questions as pickers. Only the latest unanswered card takes input; answers go
 * back as one chat message, so the planner reads them like any reply.
 */
export function QuestionCard({
  questions,
  active,
  onSubmit
}: {
  questions: PlannerQuestion[]
  /** False once answered, or while the session can't take a reply. */
  active: boolean
  onSubmit: (text: string) => Promise<void>
}): React.JSX.Element {
  const [answers, setAnswers] = useState<Answer[]>(() => questions.map(() => EMPTY))
  const [sending, setSending] = useState(false)

  const update = (i: number, fn: (a: Answer) => Answer): void =>
    setAnswers((all) => all.map((a, j) => (j === i ? fn(a) : a)))

  const pick = (i: number, q: PlannerQuestion, label: string): void =>
    update(i, (a) => {
      if (!q.multiSelect) return { ...a, picked: [label], useOther: false }
      const picked = a.picked.includes(label)
        ? a.picked.filter((l) => l !== label)
        : [...a.picked, label]
      return { ...a, picked }
    })

  const complete = answers.every((a) => valuesOf(a).length > 0)

  const submit = async (): Promise<void> => {
    if (!complete || sending) return
    setSending(true)
    try {
      await onSubmit(formatAnswers(questions, answers.map(valuesOf)))
    } finally {
      setSending(false)
    }
  }

  if (!active) {
    return (
      <div className="flex flex-col gap-1.5 rounded-xl border bg-card/50 px-4 py-3 text-sm">
        {questions.map((q, i) => (
          <p key={i} className="flex items-baseline gap-2 text-muted-foreground">
            {q.header && (
              <span className="shrink-0 rounded-full border px-2 py-px text-[11px] font-medium">
                {q.header}
              </span>
            )}
            <span className="min-w-0">{q.question}</span>
          </p>
        ))}
      </div>
    )
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        void submit()
      }}
      className="flex flex-col gap-5 rounded-xl border bg-card px-4 py-4"
    >
      {questions.map((q, i) => {
        const a = answers[i]
        return (
          <fieldset key={i} className="flex flex-col gap-2" disabled={sending}>
            <legend className="mb-2 flex items-baseline gap-2 text-sm">
              {q.header && (
                <span className="shrink-0 rounded-full bg-muted px-2 py-px text-[11px] font-medium">
                  {q.header}
                </span>
              )}
              <span className="font-medium">{q.question}</span>
              {q.multiSelect && (
                <span className="shrink-0 text-xs text-muted-foreground">Pick any</span>
              )}
            </legend>
            {q.options.map((o) => {
              const label = o.label.replace(RECOMMENDED, '')
              const recommended = RECOMMENDED.test(o.label)
              const selected = a.picked.includes(label)
              return (
                <button
                  key={o.label}
                  type="button"
                  role={q.multiSelect ? 'checkbox' : 'radio'}
                  aria-checked={selected}
                  onClick={() => pick(i, q, label)}
                  className={cn(
                    'flex items-start gap-3 rounded-lg border px-3 py-2 text-left text-sm transition-colors hover:bg-muted/60',
                    selected && 'border-ring/70 bg-muted/60'
                  )}
                >
                  <Mark selected={selected} multi={q.multiSelect} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2 font-medium">
                      {label}
                      {recommended && (
                        <span className="rounded-full bg-amber-500/15 px-1.5 py-px text-[10px] font-medium text-amber-500">
                          Recommended
                        </span>
                      )}
                    </span>
                    {o.description && (
                      <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                        <Inline>{o.description}</Inline>
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
            <label
              className={cn(
                'flex items-center gap-3 rounded-lg border px-3 py-2 text-sm transition-colors focus-within:border-ring/70',
                a.useOther && 'border-ring/70 bg-muted/60'
              )}
            >
              <button
                type="button"
                role={q.multiSelect ? 'checkbox' : 'radio'}
                aria-checked={a.useOther}
                aria-label="Use my own answer"
                onClick={() =>
                  update(i, (x) =>
                    q.multiSelect
                      ? { ...x, useOther: !x.useOther }
                      : { ...x, picked: [], useOther: true }
                  )
                }
              >
                <Mark selected={a.useOther} multi={q.multiSelect} />
              </button>
              <input
                value={a.other}
                placeholder="Other…"
                onChange={(e) => {
                  const other = e.target.value
                  update(i, (x) =>
                    q.multiSelect
                      ? { ...x, other, useOther: other.trim().length > 0 }
                      : { ...x, other, useOther: true, picked: [] }
                  )
                }}
                className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground"
              />
            </label>
          </fieldset>
        )
      })}
      <div className="flex items-center justify-end gap-3">
        {!complete && (
          <span className="text-xs text-muted-foreground">Answer each question to send.</span>
        )}
        <Button type="submit" size="sm" disabled={!complete || sending}>
          <SendHorizontal /> Send answers
        </Button>
      </div>
    </form>
  )
}

function Mark({ selected, multi }: { selected: boolean; multi: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(
        'mt-0.5 flex size-4 shrink-0 items-center justify-center border',
        multi ? 'rounded' : 'rounded-full',
        selected ? 'border-foreground bg-foreground text-background' : 'border-muted-foreground/60'
      )}
    >
      {selected && <Check className="size-3" strokeWidth={3} />}
    </span>
  )
}
