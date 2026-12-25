/**
 * The 3D stage, from whoever has it. The provider in the root layout fetches it only after the page
 * has started, and that copy of the file list brings three.js a second time. A 3D page therefore
 * carries the stage among its own files, which the browser fetches from the first moment, and hands
 * it over here. The front page has no such files and still fetches it when it is calm.
 */
type StageModule = typeof import('./ModelStage');

let stage: Promise<StageModule> | null = null;

export function haveStage(module: StageModule): void {
  stage ??= Promise.resolve(module);
}

export function loadStage(): Promise<StageModule> {
  stage ??= import('./ModelStage').catch((err: unknown) => {
    // A dropped connection must not spoil the next try.
    stage = null;
    throw err;
  });
  return stage;
}
