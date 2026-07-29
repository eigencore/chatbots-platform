/**
 * Loads the Cheo widget in development mode.
 *
 * In dev, Vite transforms `src/widget/index.ts` on the fly — we import it as a
 * regular module and it attaches `window.Cheo`. In production the widget is a
 * pre-built IIFE bundle loaded via <script> from `dist-widget/cheo-widget.js`.
 */

const AGENT_URL = import.meta.env.VITE_AGENT_API_URL ?? 'http://localhost:8000'

let loaded = false

export async function loadWidget(): Promise<void> {
  if (loaded) return
  loaded = true

  // Dev: import the widget entry directly — Vite transforms it on the fly.
  if (import.meta.env.DEV) {
    await import('../widget/index')
  } else {
    // Prod: the pre-built bundle is copied into public/ at build time.
    await new Promise<void>((resolve, reject) => {
      const script = document.createElement('script')
      script.src = '/cheo-widget.js'
      script.onload = () => resolve()
      script.onerror = () => reject(new Error('Failed to load Cheo widget'))
      document.head.appendChild(script)
    })
  }

  window.Cheo?.('init', { agentUrl: AGENT_URL, position: 'bottom-right' })
}
