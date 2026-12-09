/**
 * The planner's `questions` block: a fenced code block with the language `questions`. Shared by
 * the renderer (which shows it as pickers) and the main process (which flags the session as
 * waiting for answers), so the two never disagree on what counts as one. Group 1 is the JSON.
 */
export const QUESTIONS_BLOCK = /```questions[^\n]*\n([\s\S]*?)```/

/** Whether a reply ends its turn by asking the user questions. */
export function hasQuestionsBlock(text: string): boolean {
  return QUESTIONS_BLOCK.test(text)
}
