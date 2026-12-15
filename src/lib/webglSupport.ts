import { WebGLRenderer } from 'three';

function isUsableWebGLContext(
  ctx: RenderingContext | null
): ctx is WebGLRenderingContext | WebGL2RenderingContext {
  return (
    ctx !== null &&
    typeof (ctx as WebGLRenderingContext).isContextLost === 'function' &&
    !(ctx as WebGLRenderingContext).isContextLost()
  );
}

/**
 * Probes whether a WebGL context can be created in the current browser environment.
 * Immediately releases any probed context so no WebGL context slot is leaked.
 */
export function detectWebGLSupport(): boolean {
  if (typeof document === 'undefined') {
    return false;
  }

  let canvas: HTMLCanvasElement | null = null;
  try {
    canvas = document.createElement('canvas');
    const attempts: Array<{
      kind: 'webgl2' | 'webgl';
      attrs: WebGLContextAttributes;
    }> = [
      {
        kind: 'webgl2',
        attrs: { alpha: true, antialias: true, powerPreference: 'default' },
      },
      {
        kind: 'webgl2',
        attrs: {
          alpha: true,
          antialias: false,
          powerPreference: 'default',
          failIfMajorPerformanceCaveat: false,
        },
      },
      {
        kind: 'webgl',
        attrs: {
          alpha: true,
          antialias: false,
          failIfMajorPerformanceCaveat: false,
        },
      },
    ];

    for (const attempt of attempts) {
      const ctx = canvas.getContext(attempt.kind, attempt.attrs);
      if (isUsableWebGLContext(ctx)) {
        try {
          ctx.getExtension('WEBGL_lose_context')?.loseContext();
        } catch {
          // Ignore extension errors during probe cleanup
        }
        return true;
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  }
}

/**
 * Creates a Three.js WebGLRenderer, retrying with conservative context
 * attributes if initial creation fails.
 */
export function createResilientWebGLRenderer(
  canvas: HTMLCanvasElement
): WebGLRenderer {
  try {
    return new WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'default',
    });
  } catch {
    return new WebGLRenderer({
      canvas,
      antialias: false,
      alpha: true,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    });
  }
}
