/**
 * Notifications carry real news only: a streak about to be lost, or a real alarm on the student's
 * plant. At most one a day; the streak (time-bound, once a week) goes before an alarm. Pure.
 */
import { dayOfWeek, type WeekGoal } from './rules';

export type PushKind = 'streak' | 'alarm';

export interface PushMessage {
  title: string;
  body: string;
  /** Same-site path the notification opens. */
  url: string;
  tag: PushKind;
}

export interface PushPrefs {
  streak: boolean;
  alarm: boolean;
}

const SATURDAY = 5;

/**
 * Saturday (the daily job runs at 07:00 UTC), at least one week of streak to lose, this week's goal
 * not met yet and still reachable with the days left, and not sent already this week.
 */
export function streakAtRisk(o: {
  today: string;
  goal: WeekGoal;
  daysThisWeek: number;
  playedToday: boolean;
  streakWeeks: number;
  sentThisWeek: boolean;
}): boolean {
  if (o.sentThisWeek || o.streakWeeks < 1) return false;
  const dow = dayOfWeek(o.today);
  if (dow !== SATURDAY) return false;
  const needed = o.goal - o.daysThisWeek;
  if (needed <= 0) return false;
  const daysLeft = 7 - dow - (o.playedToday ? 1 : 0);
  return needed <= daysLeft;
}

export function pickNotification(o: {
  today: string;
  lastSentDay: string | null;
  prefs: PushPrefs;
  streakRisk: boolean;
  newAlarm: boolean;
}): PushKind | null {
  if (o.lastSentDay === o.today) return null;
  if (o.prefs.streak && o.streakRisk) return 'streak';
  if (o.prefs.alarm && o.newAlarm) return 'alarm';
  return null;
}

export function streakMessage(o: { needed: number; streakWeeks: number }): PushMessage {
  return {
    title: 'Your streak is at risk',
    body: `${o.needed} more day${o.needed === 1 ? '' : 's'} by Sunday keeps your ${o.streakWeeks}-week streak. Today's prediction takes 3 minutes.`,
    url: '/predict?from=push',
    tag: 'streak',
  };
}

const ALARM_WORDS: Record<string, string> = {
  LAHH: 'level very high',
  LAH: 'level high',
  LAL: 'level low',
  LALL: 'level very low',
  TAH: 'temperature high',
};

export function alarmMessage(o: { tag: string; kind: string }): PushMessage {
  const words = ALARM_WORDS[o.kind];
  return {
    title: 'Alarm on your plant',
    body: `${o.tag}${words ? ` (${words})` : ''} went off while you were away. Open your plant to see what happened.`,
    url: '/plant?from=push',
    tag: 'alarm',
  };
}

/** Browsers' push services. The server only ever posts to these. */
const PUSH_HOSTS = [
  /^fcm\.googleapis\.com$/,
  /^updates\.push\.services\.mozilla\.com$/,
  /(^|\.)push\.apple\.com$/,
  /(^|\.)notify\.windows\.com$/,
];

export function allowedPushEndpoint(raw: string): boolean {
  if (raw.length > 1000) return false;
  try {
    const u = new URL(raw);
    return u.protocol === 'https:' && u.port === '' && PUSH_HOSTS.some((re) => re.test(u.hostname));
  } catch {
    return false;
  }
}
