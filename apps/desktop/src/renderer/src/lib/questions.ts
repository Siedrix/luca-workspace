import { QUESTIONS_BLOCK as BLOCK } from '../../../shared/questions'

/** One option the planner offers for a question. */
export interface QuestionOption {
  label: string
  description?: string
}

/** A question from the planner's `questions` block, shown as a picker. */
export interface PlannerQuestion {
  header: string
  question: string
  multiSelect: boolean
  options: QuestionOption[]
}

/** A reply split around its `questions` block. */
export interface QuestionsReply {
  before: string
  questions: PlannerQuestion[]
  after: string
}


function str(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function parseQuestion(raw: unknown): PlannerQuestion | null {
  if (typeof raw !== 'object' || raw === null) return null
  const q = raw as Record<string, unknown>
  const question = str(q.question)
  const options = (Array.isArray(q.options) ? q.options : [])
    .map((o): QuestionOption | null => {
      // A bare string is accepted as a label.
      if (typeof o === 'string') return o.trim() ? { label: o.trim() } : null
      if (typeof o !== 'object' || o === null) return null
      const label = str((o as Record<string, unknown>).label)
      const description = str((o as Record<string, unknown>).description)
      return label ? { label, ...(description ? { description } : {}) } : null
    })
    .filter((o): o is QuestionOption => o !== null)
  if (!question || options.length === 0) return null
  return { header: str(q.header), question, multiSelect: q.multiSelect === true, options }
}

/**
 * Finds the planner's `questions` block in a reply. Returns null when there is none or it isn't
 * valid, so the reply shows as plain Markdown instead.
 */
export function parseQuestionsReply(text: string): QuestionsReply | null {
  const match = BLOCK.exec(text)
  if (!match) return null
  let data: unknown
  try {
    data = JSON.parse(match[1])
  } catch {
    return null
  }
  const list = Array.isArray(data) ? data : [data]
  const questions = list.map(parseQuestion).filter((q): q is PlannerQuestion => q !== null)
  if (questions.length === 0) return null
  return {
    before: text.slice(0, match.index).trim(),
    questions,
    after: text.slice(match.index + match[0].length).trim()
  }
}

/** The answers as the next chat message: one numbered item per question. */
export function formatAnswers(questions: PlannerQuestion[], answers: string[][]): string {
  return questions
    .map((q, i) => {
      const picked = answers[i]?.filter(Boolean) ?? []
      return `${i + 1}. ${q.header ? `${q.header}: ` : ''}${q.question}\n   → ${picked.length ? picked.join('; ') : 'No answer'}`
    })
    .join('\n')
}
