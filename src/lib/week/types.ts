/** What the week route returns and accepts; shared by the server, Home and Me. */
import type { WeekReport } from './report';
import { DEFAULT_GOAL, type Streak, type WeekGoal } from './rules';

export interface WeekSettings {
  goal: WeekGoal;
  goalAsked: boolean;
  emailReport: boolean;
  pushStreak: boolean;
  pushAlarm: boolean;
}

export const DEFAULT_SETTINGS: WeekSettings = {
  goal: DEFAULT_GOAL,
  goalAsked: false,
  emailReport: true,
  pushStreak: true,
  pushAlarm: true,
};

export interface WeekSummary {
  today: string;
  /** This week's Monday. */
  week: string;
  /** Days played this week. */
  days: number;
  playedToday: boolean;
  /** Days played in total (two years back). */
  playedDays: number;
  /** This week's goal. */
  goal: WeekGoal;
  streak: Streak;
  askGoal: boolean;
  /** Last week's report, if they played last week. */
  report: WeekReport | null;
  settings: WeekSettings;
  /** False for passkey-only accounts: no Monday email to offer. */
  hasEmail: boolean;
  /** VAPID public key when push is set up on this deployment. */
  pushKey: string | null;
}
