/**
 * The only things ProcessX counts about visits, in our own database. A random visitor id from the
 * device; a user id only once they sign in; no address, no browser details.
 */
import { z } from 'zod';

export const EVENT_NAMES = [
  'first_open',
  'return_visit',
  'walkthrough_start',
  'walkthrough_complete',
  'ask_gibbs',
  'first_win',
  'signin_prompt_shown',
  'signed_in',
  'install_prompt_shown',
  'installed',
  'predict_complete',
  'week_goal_met',
  'push_opt_in',
  'push_opt_out',
] as const;

export type EventName = (typeof EVENT_NAMES)[number];

const PropValue = z.union([z.string().max(60), z.number().finite(), z.boolean()]);

export const EventRequestSchema = z.object({
  vid: z.string().uuid(),
  name: z.enum(EVENT_NAMES),
  props: z
    .record(z.string().max(30), PropValue)
    .refine((p) => Object.keys(p).length <= 8, 'at most 8 props')
    .optional(),
});

export type EventRequest = z.infer<typeof EventRequestSchema>;
