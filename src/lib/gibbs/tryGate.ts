/**
 * The one permission gate for Try tools (spec 5.3), shared by the plant, every lab and the
 * universal machine adapter. Gibbs may change a control only when the student's latest turn asks
 * for a change, or accepts an offer Gibbs made in the reply just before. Never while a walkthrough
 * is paused. Asking a question is not asking for a change.
 */
const EXPLICIT_CHANGE_RE =
  /\b(set|change|adjust|drop|cut|lower|reduce|decrease|raise|increase|ramp|push|turn|switch|bypass|trip|open|close|shut|plug|foul|flood|stall|starve|deadhead|cavitate|remove|install|restore|reset|put|undo|revert|simulate|stress|run|make|kill|trigger|apply|load|break|quench)\b/i;
const QUESTION_RE = /^(?:what|why|how|when|where|which|who|does|do|did|is|are|was|suppose|if|explain|describe|tell me|show me where|point to)\b/i;
const ACCEPTANCE_RE =
  /^(?:yes|yeah|yep|yup|sure|ok|okay|please|go ahead|do it|try it|show me|let'?s do it|let'?s try|sounds good|go for it)\b/i;
const PRIOR_OFFER_RE = /\b(want me to|shall i|would you like me to|should i)\b/i;

export type GateMessage = { role: 'user' | 'assistant'; content: string };

export function canRunTryTool(messages: ReadonlyArray<GateMessage>, walkthroughPaused = false): boolean {
  if (walkthroughPaused) return false;
  const last = messages[messages.length - 1];
  if (!last || last.role !== 'user') return false;
  const text = last.content.trim();
  if (!text) return false;
  const prev = messages[messages.length - 2];
  if (prev?.role === 'assistant' && PRIOR_OFFER_RE.test(prev.content) && ACCEPTANCE_RE.test(text)) return true;
  if (QUESTION_RE.test(text)) return false;
  return EXPLICIT_CHANGE_RE.test(text);
}
