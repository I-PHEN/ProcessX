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
