/**
 * Whether the student is talking with Gibbs right now. The header, the View menu and the camera bar
 * read this and step aside, so the talk works the same in every lab and in the plant.
 */
import { useSyncExternalStore } from 'react';

let talking = false;
const listeners = new Set<() => void>();
let starter: (() => void) | null = null;

export const isTalking = () => talking;

export function setTalking(next: boolean): void {
  if (talking === next) return;
  talking = next;
  listeners.forEach((cb) => cb());
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

const notTalking = () => false;

export function useTalking(): boolean {
  return useSyncExternalStore(subscribe, isTalking, notTalking);
}

let panelOpen = false;

/** Gibbs' bar has something open above it: an answer, the notebook or the message line. */
export function setGibbsPanelOpen(next: boolean): void {
  if (panelOpen === next) return;
  panelOpen = next;
  listeners.forEach((cb) => cb());
}

const isPanelOpen = () => panelOpen;

/** For the small buttons near his bar, which step aside so they never sit on his answer. */
export function useGibbsPanelOpen(): boolean {
  return useSyncExternalStore(subscribe, isPanelOpen, notTalking);
}

let closer: (() => void) | null = null;

/** Gibbs' own bar registers how a finished answer is put away. */
export function registerPanelCloser(close: () => void): () => void {
  closer = close;
  return () => {
    if (closer === close) closer = null;
  };
}

/** The student has moved on to a part: puts away what Gibbs has finished saying, never an answer under way. */
export function closeGibbsPanel(): void {
  closer?.();
}

/** Gibbs' own bar registers how a talk begins; the story's microphone button then uses it. */
export function registerTalkStarter(start: () => void): () => void {
  starter = start;
  return () => {
    if (starter === start) starter = null;
  };
}

/** Call from the tap itself: the browser only opens a microphone and sound from a real tap. */
export function askToTalk(): void {
  starter?.();
}
