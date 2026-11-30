// Renderer capabilities and the pick (v1.6, design "Renderer selection and the fallback"). Pure except
// `probeWebGL2`, which creates and drops a test context. Imports no `three`.
import type { RendererKind } from './renderer';

export type Probe = { param: RendererKind | null; webgl2: boolean };

/**
 * The `?renderer=` URL parameter: `"world"` or `"flat"`, case-insensitive, first occurrence wins; anything else
 * (absent, empty, junk) is null and shows no error.
 */
export function parseRendererParam(search: string): RendererKind | null {
  const v = new URLSearchParams(search).get('renderer')?.trim().toLowerCase();
  return v === 'world' || v === 'flat' ? v : null;
}

/** `"flat"` when asked for or when WebGL 2 is missing (even with `?renderer=world`); otherwise `"world"`. */
export function pickRenderer(probe: Probe): RendererKind {
  return probe.param === 'flat' || !probe.webgl2 ? 'flat' : 'world';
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
