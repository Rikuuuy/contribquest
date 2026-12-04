// Renderer capabilities and the pick (v1.6, design "Renderer selection and the fallback"). Pure except
// `probeWebGL2`, which creates and drops a test context. Imports no `three`.
import type { Graphics } from '../data/settings';
import type { RendererKind } from './renderer';

/** `setting` is the stored Graphics setting (`auto` when absent). */
export type Probe = { param: RendererKind | null; webgl2: boolean; setting?: Graphics };

/**
 * The `?renderer=` URL parameter: `"world"` or `"flat"`, case-insensitive, first occurrence wins; anything else
 * (absent, empty, junk) is null and shows no error.
 */
export function parseRendererParam(search: string): RendererKind | null {
  const v = new URLSearchParams(search).get('renderer')?.trim().toLowerCase();
  return v === 'world' || v === 'flat' ? v : null;
}

/** The renderer choice in effect: the `?renderer=` parameter wins over the Graphics setting (requirement 25.9). */
export function graphicsChoice(param: RendererKind | null, setting: Graphics = 'auto'): Graphics {
  return param ?? setting;
}

/**
 * `"flat"` when asked for (`?renderer=flat`, or the "Simple 2D" setting without a parameter) or when WebGL 2 is
 * missing (even with `?renderer=world` or "3D"); otherwise `"world"`.
 */
export function pickRenderer(probe: Probe): RendererKind {
  return graphicsChoice(probe.param, probe.setting) === 'flat' || !probe.webgl2 ? 'flat' : 'world';
}

/**
 * Whether a too-slow world renderer may hand over to the flat one (requirement 25.10): only under `auto`. "3D" and
 * `?renderer=world` keep the 3D view and still step quality down.
 */
export function allowsFlatSwitch(param: RendererKind | null, setting: Graphics = 'auto'): boolean {
  return graphicsChoice(param, setting) === 'auto';
}

/** True when a WebGL 2 context can be created; the test context is released at once. Never throws. */
export function probeWebGL2(doc: Pick<Document, 'createElement'> | undefined = globalThis.document): boolean {
  try {
    if (!doc) return false;
    const c = doc.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return false;
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

/** Renderer names of CPU (software) rasterizers: SwiftShader, llvmpipe, softpipe, Microsoft Basic Render Driver. */
const SOFTWARE_RE = /swiftshader|llvmpipe|softpipe|software|basic render driver|mesa offscreen/i;

/** True when a WebGL renderer name belongs to a software rasterizer. Empty or missing names are false. */
export function isSoftwareRenderer(name: string | null | undefined): boolean {
  return typeof name === 'string' && SOFTWARE_RE.test(name);
}

type GLLike = Pick<WebGL2RenderingContext, 'getExtension' | 'getParameter' | 'RENDERER'>;

/** `UNMASKED_RENDERER_WEBGL` from `WEBGL_debug_renderer_info`, else `RENDERER`; '' when neither is readable. Never throws. */
export function rendererName(gl: GLLike): string {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info') as { UNMASKED_RENDERER_WEBGL: number } | null;
    const v: unknown = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : null;
    if (typeof v === 'string' && v) return v;
    const r: unknown = gl.getParameter(gl.RENDERER);
    return typeof r === 'string' ? r : '';
  } catch {
    return '';
  }
}

export type GLProbe = { webgl2: boolean; software: boolean; renderer: string };

/**
 * Probes WebGL 2 and whether it runs on a software rasterizer. First asks for a context with
 * `failIfMajorPerformanceCaveat: true` (one context on a normal GPU); when that is refused but a plain context
 * works, the renderer counts as software. A renderer name matching `isSoftwareRenderer` also counts. Test contexts
 * are released at once. Never throws.
 */
export function probeGL(doc: Pick<Document, 'createElement'> | undefined = globalThis.document): GLProbe {
  const none: GLProbe = { webgl2: false, software: false, renderer: '' };
  try {
    if (!doc) return none;
    const context = (attrs?: WebGLContextAttributes) => doc.createElement('canvas').getContext('webgl2', attrs) as WebGL2RenderingContext | null;
    let gl = context({ failIfMajorPerformanceCaveat: true });
    const caveat = !gl;
    if (!gl) gl = context();
    if (!gl) return none;
    const renderer = rendererName(gl);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { webgl2: true, software: caveat || isSoftwareRenderer(renderer), renderer };
  } catch {
    return none;
  }
}
