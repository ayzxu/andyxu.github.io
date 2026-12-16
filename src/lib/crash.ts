/* crash — telling apart why a window failed (see components/ErrorBoundary) */

export type CrashKind = 'stale' | 'webgl' | 'other';

/** The messages browsers give when a dynamic import's file can't be loaded */
const CHUNK_ERROR =
  /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Unable to preload CSS|ChunkLoadError|Loading chunk .* failed/i;

/** Whether this browser can make a WebGL context at all */
export function canUseWebGL(): boolean {
  if (typeof document === 'undefined') return true;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    if (!gl) return false;
    // give the context straight back: browsers allow only a few at once
    (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function crashKind(error: unknown, needsWebGL = false): CrashKind {
  const message = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  if (CHUNK_ERROR.test(message)) return 'stale';
  if (/WebGL/i.test(message) || (needsWebGL && !canUseWebGL())) return 'webgl';
  return 'other';
}
