/**
 * A story is paused and the student has just spoken: do they want it back, or something more from Gibbs?
 * Only words that are nothing but an answer count. Anything with a question in it goes to Gibbs, so
 * "okay, but why is it hot?" is never mistaken for "okay".
 */
export type StoryWish = 'back' | 'more' | null;

const STORY = '(?:story|stories|walk ?through|walk through|tour|lesson|video|episode)';
type Kind = 'back' | 'more' | 'yes' | 'no' | 'fill';

/** Taken out of the sentence one after another; if nothing is left, it was only an answer. */
const PIECES: ReadonlyArray<[Kind, RegExp]> = [
  ['back', /\b(?:i )?(?:dont|do not) have (?:any |a |any more |any other |another )?(?:more |other |further )?questions?(?: anymore| again)?\b/g],
  ['back', /\bno (?:more |other |further )?questions?\b/g],
  ['more', /\b(?:not yet|not now|hold on|hang on|wait(?: a (?:minute|moment|second|bit))?|one more(?: thing| question)?|(?:i (?:still )?have |ive got )?(?:another|one more|a) question|i (?:still )?have (?:some |more )?questions?|(?:dont|do not) (?:go|continue|start)(?: back)?(?: yet)?)\b/g],
  ['back', new RegExp(`\\b(?:go|get|going|return|head|move|come|take (?:me|us)|bring (?:me|us)|switch) ?(?:right |straight )?(?:back|on|over)?(?: on)?(?: (?:to|with|into) (?:the |our |my |your )?${STORY})\\b`, 'g')],
  ['back', new RegExp(`\\b(?:continue|resume|carry on|keep going|go on|proceed|play|finish|start)(?: (?:on )?(?:with |to )?(?:the |our |my |your )?${STORY})\\b`, 'g')],
  ['back', new RegExp(`\\bback to (?:the |our |my |your )?${STORY}\\b`, 'g')],
  ['back', /\b(?:go|going|get|take (?:me|us)|bring (?:me|us)|head|move|come) (?:right |straight )?back(?: there| to it)?\b/g],
  ['back', /\b(?:continue|resume|carry on|keep going|go on|proceed|move on|go ahead)\b/g],
  ['back', /\b(?:i ?m|i am|am|we ?re|we are) (?:now |all |totally |quite |very )?(?:fine|good|ok|okay|alright|all right|done|set|clear|satisfied|cool|ready)\b/g],
  ['back', /\b(?:thats|that is|thatll be|that will be|that was) (?:all|it|everything|enough|fine|good|clear|perfect|great)(?: (?:i (?:need|needed|wanted)|from me|for me))?\b/g],
  ['back', /\b(?:nothing (?:else|more)|never ?mind|got it|understood|makes sense|it makes sense|all clear|its clear|i (?:get|got|understand|understood|see) (?:it|that)|i (?:get|understand|see))(?: now)?\b/g],
  ['back', /\b(?:lets|let us) go\b/g],
  ['yes', /\b(?:yes|yeah|yep|yup|yh|yah|ya|sure|of course|definitely|absolutely|please do|lets do (?:it|that)|do (?:it|that)|sounds good|why not)\b/g],
  ['no', /\b(?:no|nope|nah)\b/g],
  ['fill', /\b(?:okay|ok|kay|so|now|then|please|thanks|thank you|thank|very much|a lot|gibbs|well|oh|um|uh|hmm|ah|right|alright|all right|cool|great|nice|good|perfect|and|you can|we can|i can|can we|can you|could we|could you|shall we|should we|we should|you should|lets|let us|just|i think|i guess|for now|at the moment|actually|again|it can|want to|i want to|i want you to|id like to|we|you|i|it|to|the|a|for|with|that|this|too|bye)\b/g],
];

const plain = (said: string) =>
  said
    .toLowerCase()
    .replace(/[’'`]/g, '')
    .replace(/[^a-z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

/** `offered`: Gibbs has just asked "Shall we go back to the story?", so a bare yes or no is an answer. */
export function storyWish(said: string, offered: boolean): StoryWish {
  let left = plain(said);
  if (!left || left.split(' ').length > 22) return null;
  const found = new Set<Kind>();
  for (const [kind, re] of PIECES) {
    left = left.replace(re, () => {
      found.add(kind);
      return ' ';
    });
  }
  if (left.trim()) return null;
  if (found.has('more')) return 'more';
  if (found.has('back')) return 'back';
  if (!offered) return null;
  if (found.has('no')) return 'more';
  return 'back';
}

/** What he says himself, recorded once in his own voice: no AI, no waiting. */
export const STORY_OFFER = { text: 'Shall we go back to the story?', url: '/audio/am_puck/talk/back_to_story.mp3' } as const;
export const STORY_MORE = { text: 'Of course. What would you like to know?', url: '/audio/am_puck/talk/what_would_you_like.mp3' } as const;
