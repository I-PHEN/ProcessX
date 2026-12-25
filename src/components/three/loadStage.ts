/**
 * The 3D stage, fetched once. The provider in the root layout asks for it only after the page has
 * started, a second late on a phone, and its copy of the file list includes three.js again. So each
 * 3D page asks first, as its own code arrives: whoever calls first decides which files are used.
 */
type StageModule = typeof import('./ModelStage');

let loading: Promise<StageModule> | null = null;

export function loadStage(load: () => Promise<StageModule> = () => import('./ModelStage')): Promise<StageModule> {
  loading ??= load().catch((err: unknown) => {
    // A dropped connection must not spoil the next try.
    loading = null;
    throw err;
  });
  return loading;
}
