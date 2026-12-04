import { describe, expect, it, vi } from 'vitest';
import { allowsFlatSwitch, graphicsChoice, isSoftwareRenderer, parseRendererParam, pickRenderer, probeGL, probeWebGL2, rendererName } from '../../src/render/caps';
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
  it('follows the Graphics setting unless ?renderer= is given (requirement 25.9)', () => {
    expect(pickRenderer({ param: null, webgl2: true, setting: 'auto' })).toBe('world');
    expect(pickRenderer({ param: null, webgl2: true, setting: 'world' })).toBe('world');
    expect(pickRenderer({ param: null, webgl2: true, setting: 'flat' })).toBe('flat');
    expect(pickRenderer({ param: null, webgl2: false, setting: 'world' })).toBe('flat');
    expect(pickRenderer({ param: 'flat', webgl2: true, setting: 'world' })).toBe('flat');
    expect(pickRenderer({ param: 'world', webgl2: true, setting: 'flat' })).toBe('world');
  });
});

describe('graphicsChoice and allowsFlatSwitch', () => {
  it('lets the parameter win over the setting', () => {
    expect(graphicsChoice(null)).toBe('auto');
    expect(graphicsChoice(null, 'flat')).toBe('flat');
    expect(graphicsChoice('flat', 'world')).toBe('flat');
    expect(graphicsChoice('world', 'auto')).toBe('world');
  });
  it('allows the switch to flat only under Auto', () => {
    expect(allowsFlatSwitch(null)).toBe(true);
    expect(allowsFlatSwitch(null, 'auto')).toBe(true);
    expect(allowsFlatSwitch(null, 'world')).toBe(false);
    expect(allowsFlatSwitch(null, 'flat')).toBe(false);
    expect(allowsFlatSwitch('world', 'auto')).toBe(false);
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

describe('isSoftwareRenderer', () => {
  it('matches software rasterizers, case-insensitive', () => {
    for (const name of [
      'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
      'Google SwiftShader',
      'llvmpipe (LLVM 15.0.7, 256 bits)',
      'Mesa/X.org, llvmpipe (LLVM 12.0.0, 256 bits)',
      'softpipe',
      'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'Software Rasterizer',
      'Mesa OffScreen',
    ])
      expect(isSoftwareRenderer(name)).toBe(true);
  });
  it('does not match hardware GPUs or empty names', () => {
    for (const name of [
      'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)',
      'Apple GPU',
      'Adreno (TM) 610',
      'Mali-G52',
      'Mesa Intel(R) UHD Graphics 620 (KBL GT2)',
      'WebKit WebGL',
      '',
    ])
      expect(isSoftwareRenderer(name)).toBe(false);
    expect(isSoftwareRenderer(null)).toBe(false);
    expect(isSoftwareRenderer(undefined)).toBe(false);
  });
});

/** A fake WebGL 2 context with a renderer name and, optionally, the debug extension. */
const fakeGL = (renderer: string, unmasked: string | null, lose = vi.fn()) => ({
  RENDERER: 1,
  getParameter: (p: number) => (p === 1 ? renderer : p === 2 ? unmasked : null),
  getExtension: (n: string) => (n === 'WEBGL_debug_renderer_info' ? (unmasked === null ? null : { UNMASKED_RENDERER_WEBGL: 2 }) : n === 'WEBGL_lose_context' ? { loseContext: lose } : null),
});

describe('rendererName', () => {
  it('prefers the unmasked name and falls back to RENDERER', () => {
    expect(rendererName(fakeGL('WebKit WebGL', 'llvmpipe') as never)).toBe('llvmpipe');
    expect(rendererName(fakeGL('WebKit WebGL', null) as never)).toBe('WebKit WebGL');
  });
  it('is empty when reading throws', () => {
    const gl = {
      getExtension: () => {
        throw new Error('blocked');
      },
    };
    expect(rendererName(gl as never)).toBe('');
  });
});

describe('probeGL', () => {
  /** A document whose contexts come from `make(attrs)`, called once per canvas. */
  const doc = (make: (attrs?: WebGLContextAttributes) => unknown) =>
    ({ createElement: () => ({ getContext: (_: string, attrs?: WebGLContextAttributes) => make(attrs) }) }) as unknown as Document;

  it('reports a hardware GPU from one caveat-checked context and releases it', () => {
    const lose = vi.fn();
    const make = vi.fn(() => fakeGL('WebKit WebGL', 'ANGLE (NVIDIA GeForce RTX 3060)', lose));
    expect(probeGL(doc(make))).toEqual({ webgl2: true, software: false, renderer: 'ANGLE (NVIDIA GeForce RTX 3060)' });
    expect(make).toHaveBeenCalledOnce();
    expect(make).toHaveBeenCalledWith({ failIfMajorPerformanceCaveat: true });
    expect(lose).toHaveBeenCalledOnce();
  });
  it('treats a software renderer name as software', () => {
    expect(probeGL(doc(() => fakeGL('WebKit WebGL', 'Google SwiftShader')))).toMatchObject({ webgl2: true, software: true });
  });
  it('treats a refused caveat context with a working plain one as software', () => {
    const make = (attrs?: WebGLContextAttributes) => (attrs?.failIfMajorPerformanceCaveat ? null : fakeGL('WebKit WebGL', null));
    expect(probeGL(doc(make))).toEqual({ webgl2: true, software: true, renderer: 'WebKit WebGL' });
  });
  it('reports no WebGL 2 without a document, a context, or when creation throws', () => {
    const none = { webgl2: false, software: false, renderer: '' };
    expect(probeGL(undefined)).toEqual(none);
    expect(probeGL(doc(() => null))).toEqual(none);
    expect(
      probeGL(
        doc(() => {
          throw new Error('blocked');
        }),
      ),
    ).toEqual(none);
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

  it('passes the software flag and swaps to flat without a notice when the world renderer is too slow', async () => {
    let slow: (() => void) | undefined;
    let software: boolean | undefined;
    const world = stub('world');
    const mod: WorldModule = {
      createWorldRenderer: (_h, d) => {
        slow = d?.onSlow;
        software = d?.software;
        return world;
      },
    };
    const onSwap = vi.fn();
    const onNotice = vi.fn();
    await createRenderer('world', { host, createFlat: () => stub('flat'), loadWorld: async () => mod, software: true, onSwap, onNotice });
    expect(software).toBe(true);
    slow?.();
    expect(world.dispose).toHaveBeenCalledOnce();
    expect((onSwap.mock.calls[0]![0] as Renderer).kind).toBe('flat');
    expect(onNotice).not.toHaveBeenCalled();
  });

  it('passes no onSlow when the switch to flat is off ("3D" setting)', async () => {
    let hasSlow: boolean | undefined;
    const mod: WorldModule = {
      createWorldRenderer: (_h, d) => {
        hasSlow = d !== undefined && 'onSlow' in d;
        return stub('world');
      },
    };
    await createRenderer('world', { host, createFlat: () => stub('flat'), loadWorld: async () => mod, flatSwitch: false });
    expect(hasSlow).toBe(false);
  });
});
