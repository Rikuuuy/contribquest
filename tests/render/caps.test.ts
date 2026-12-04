import { describe, expect, it, vi } from 'vitest';
import { parseRendererParam, pickRenderer, probeWebGL2 } from '../../src/render/caps';
import { createRenderer, FALLBACK_LINE, type Renderer, type WorldModule } from '../../src/render/renderer';

describe('parseRendererParam', () => {
  it('reads world and flat, case-insensitive', () => {
    expect(parseRendererParam('?renderer=world')).toBe('world');
    expect(parseRendererParam('?renderer=FLAT')).toBe('flat');
    expect(parseRendererParam('?demo&renderer=Flat')).toBe('flat');
  });
  it('treats absent and junk values as null', () => {
    expect(parseRendererParam('')).toBeNull();
    expect(parseRendererParam('?demo')).toBeNull();
    expect(parseRendererParam('?renderer=')).toBeNull();
    expect(parseRendererParam('?renderer=webgpu')).toBeNull();
    expect(parseRendererParam('?renderer=<script>')).toBeNull();
  });
  it('uses the first occurrence when repeated', () => {
    expect(parseRendererParam('?renderer=flat&renderer=world')).toBe('flat');
    expect(parseRendererParam('?renderer=world&renderer=flat')).toBe('world');
    expect(parseRendererParam('?renderer=junk&renderer=flat')).toBeNull();
  });
});

describe('pickRenderer', () => {
  it('covers all four probe combinations', () => {
    expect(pickRenderer({ param: null, webgl2: true })).toBe('world');
    expect(pickRenderer({ param: null, webgl2: false })).toBe('flat');
    expect(pickRenderer({ param: 'flat', webgl2: true })).toBe('flat');
    expect(pickRenderer({ param: 'flat', webgl2: false })).toBe('flat');
  });
  it('gives flat for ?renderer=world without WebGL 2', () => {
    expect(pickRenderer({ param: 'world', webgl2: false })).toBe('flat');
    expect(pickRenderer({ param: 'world', webgl2: true })).toBe('world');
  });
});

describe('probeWebGL2', () => {
  const doc = (getContext: () => unknown) => ({ createElement: () => ({ getContext }) }) as unknown as Document;
  it('is false without a document, a context, or when creation throws', () => {
    expect(probeWebGL2(undefined)).toBe(false);
    expect(probeWebGL2(doc(() => null))).toBe(false);
    expect(
      probeWebGL2(
        doc(() => {
          throw new Error('blocked');
        }),
      ),
    ).toBe(false);
  });
  it('is true with a context and releases it', () => {
    const lose = vi.fn();
    expect(probeWebGL2(doc(() => ({ getExtension: () => ({ loseContext: lose }) })))).toBe(true);
    expect(lose).toHaveBeenCalledOnce();
  });
});

describe('createRenderer', () => {
  const stub = (kind: Renderer['kind']): Renderer => ({
    kind,
    mount: vi.fn(),
    showTeaser: vi.fn(),
    showMap: vi.fn(),
    showFight: vi.fn(),
    onEvents: vi.fn(),
    pick: () => null,
    hover: vi.fn(),
    setReduced: vi.fn(),
    say: vi.fn(),
    heroAct: vi.fn(),
    stop: vi.fn(),
    dispose: vi.fn(),
  });
  const host = {} as HTMLElement;

  it('makes the flat renderer without loading the world chunk', async () => {
    const loadWorld = vi.fn();
    const r = await createRenderer('flat', { host, createFlat: () => stub('flat'), loadWorld });
    expect(r.kind).toBe('flat');
    expect(loadWorld).not.toHaveBeenCalled();
  });

  it('falls back to flat with one warning and the notice when the chunk fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const onNotice = vi.fn();
    const r = await createRenderer('world', {
      host,
      createFlat: () => stub('flat'),
      loadWorld: () => Promise.reject(new Error('chunk 404')),
      onNotice,
    });
    expect(r.kind).toBe('flat');
    expect(warn).toHaveBeenCalledOnce();
    expect(onNotice).toHaveBeenCalledExactlyOnceWith(FALLBACK_LINE);
    warn.mockRestore();
  });

  it('falls back to flat when creating the WebGL renderer throws', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const mod: WorldModule = {
      createWorldRenderer: () => {
        throw new Error('no GL');
      },
    };
    const r = await createRenderer('world', { host, createFlat: () => stub('flat'), loadWorld: async () => mod });
    expect(r.kind).toBe('flat');
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('swaps to flat once when a running world renderer fails', async () => {
    let fail: ((reason: string) => void) | undefined;
    const world = stub('world');
    const mod: WorldModule = {
      createWorldRenderer: (_h, d) => {
        fail = d?.onFail;
        return world;
      },
    };
    const onSwap = vi.fn();
    const onNotice = vi.fn();
    const r = await createRenderer('world', { host, createFlat: () => stub('flat'), loadWorld: async () => mod, onSwap, onNotice });
    expect(r).toBe(world);
    fail?.('context lost');
    expect(world.dispose).toHaveBeenCalledOnce();
    expect(onSwap).toHaveBeenCalledOnce();
    expect((onSwap.mock.calls[0]![0] as Renderer).kind).toBe('flat');
    expect(onNotice).toHaveBeenCalledExactlyOnceWith(FALLBACK_LINE);
  });
});
