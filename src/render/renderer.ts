// The drawing back end behind one interface (v1.6, design "Types" and "Renderer selection and the fallback"). The
// world renderer (`./world/index.ts`, Three.js) is loaded with a dynamic `import()`, so `three` stays in its own
// chunk; the flat Canvas 2D renderer (`./flat.ts`) is the fallback. `createRenderer` swaps to flat when the chunk
// fails to load, the `WebGLRenderer` cannot be created, or the world renderer gives up later (context lost for 3 s,
// repeated frame errors). A swap never touches run state: the caller shows the new renderer with the same state.
import type { GameEvent, RunState } from '../engine';
import type { GameMap, Pos } from '../mapgen';
import type { RouteView } from './map/route-view';
import type { IdleAction } from './personality';
import type { WorldRendererDeps } from './world/index';

export type RendererKind = 'world' | 'flat';

/** A visual-only hero action on the map. */
export type HeroAct = IdleAction | { kind: 'tap' };

export interface Renderer {
  kind: RendererKind;
  /** Moves the canvas (and overlay) into `host` and resizes to it. */
  mount(host: HTMLElement): void;
  showTeaser(map: GameMap): void;
  showMap(state: RunState, view: RouteView, opts: { rise: boolean }): void;
  showFight(state: RunState): void;
  /** Effects and animations for the last step's events; never dispatches. */
  onEvents(state: RunState, events: readonly GameEvent[]): void;
  /** The tile or boss node under the pointer, or null. */
  pick(clientX: number, clientY: number): Pos | null;
  /** Brightens the highlight on `pos` (pointer hover or pad focus); null clears (requirement 23.1). */
  hover(pos: Pos | null): void;
  setReduced(on: boolean): void;
  /** The hero's speech bubble on the map: 2.4 s, fading in and out, kept inside the map (requirement 9.2). */
  say(state: RunState, text: string): void;
  /** An idle fidget or "z" (requirements 10.1, 10.2), or the gold sparks of a hero tap (8.1), on the map. */
  heroAct(state: RunState, act: HeroAct): void;
  /** No frames until the next `show*`. */
  stop(): void;
  dispose(): void;
}

/** The world renderer module's entry, as loaded by the dynamic import. */
export type WorldModule = {
  createWorldRenderer(host: HTMLElement, deps?: WorldRendererDeps): Renderer;
};

/** The log line shown once when the 3D view cannot be used (requirement 24.2). */
export const FALLBACK_LINE = '3D view unavailable, using the simple view.';

export type CreateRendererDeps = {
  /** Where the first renderer's canvas goes (the teaser or the map host). */
  host: HTMLElement;
  /** Makes the flat renderer (task 13.2); injected so this module never loads it twice or in tests. */
  createFlat: (host: HTMLElement) => Renderer;
  coarse?: boolean;
  /** The WebGL renderer is a software rasterizer (`probeGL`): the world renderer starts at `potato`. */
  software?: boolean;
  reduced?: boolean;
  /** False keeps the 3D view when even `potato` is too slow ("3D" setting, `allowsFlatSwitch`); defaults to true. */
  flatSwitch?: boolean;
  /** Loads the world chunk; defaults to `import('./world/index')`. */
  loadWorld?: () => Promise<WorldModule>;
  /** Called when a running world renderer fails and the flat one replaces it; show it with the current state. */
  onSwap?: (flat: Renderer) => void;
  /** Called at most once per `createRenderer` call with `FALLBACK_LINE`, for the log area. */
  onNotice?: (line: string) => void;
};

const defaultLoadWorld = (): Promise<WorldModule> => import('./world/index');

/**
 * The renderer of `kind`. `"flat"` resolves at once. `"world"` loads the chunk and creates the renderer; on an
 * import or creation failure it resolves with the flat renderer, logging one `console.warn` and the notice. It
 * never rejects.
 */
export async function createRenderer(kind: RendererKind, deps: CreateRendererDeps): Promise<Renderer> {
  if (kind === 'flat') return deps.createFlat(deps.host);
  let noticed = false;
  const notice = () => {
    if (noticed) return;
    noticed = true;
    deps.onNotice?.(FALLBACK_LINE);
  };
  let world: Renderer | null = null;
  const swap = (withNotice: boolean) => {
    const flat = deps.createFlat(deps.host);
    try {
      world?.dispose();
    } catch {
      // A failed GL renderer may throw on dispose; the flat renderer takes over either way.
    }
    if (withNotice) notice();
    deps.onSwap?.(flat);
  };
  try {
    const mod = await (deps.loadWorld ?? defaultLoadWorld)();
    world = mod.createWorldRenderer(deps.host, {
      coarse: deps.coarse ?? false,
      software: deps.software ?? false,
      reduced: deps.reduced ?? false,
      // The world renderer already logged the reason with its own `console.warn`.
      onFail: () => swap(true),
      // Too slow even at `potato`: the world renderer logged a `console.info`; no notice, nothing failed.
      ...(deps.flatSwitch === false ? {} : { onSlow: () => swap(false) }),
    });
    return world;
  } catch (e) {
    console.warn(`${FALLBACK_LINE} (${e instanceof Error ? e.message : String(e)})`);
    notice();
    return deps.createFlat(deps.host);
  }
}
