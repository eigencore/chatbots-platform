/**
 * Cheo widget — entry point.
 *
 * Exposes `window.Cheo(command, ...args)` with a command queue:
 * calls made before `init` are buffered and replayed once `init` runs.
 *
 * @example
 * // Page embed
 * <script src="/cheo-widget.js"></script>
 * <script>
 *   Cheo('setContext', { page: '/payments', userId: 'u123' });
 *   Cheo('init', { agentUrl: 'http://localhost:8000' });
 * </script>
 */

import { createBubble } from './bubble'
import { createChatView } from './chat/chat-view'
import { createPanel } from './panel'
import type { PanelController } from './panel'
import { getStyles } from './styles'
import {
  clearContext,
  setContext,
  setUser,
} from './context'
import type { ChatContext, UserInfo, WidgetConfig, WidgetPosition } from './types'

/* ── State ────────────────────────────────────────────────────────────── */

let initialized = false
let panel: PanelController | null = null

const queue: Array<{ command: string; args: unknown[] }> = []

/* ── Command handlers ─────────────────────────────────────────────────── */

function handleInit(config: WidgetConfig): void {
  if (initialized) return

  const position: WidgetPosition = config.position ?? 'bottom-right'

  // 1. Inject styles.
  const style = document.createElement('style')
  style.setAttribute('data-cheo-widget', '')
  style.textContent = getStyles()
  document.head.appendChild(style)

  // 2. Create root container.
  const root = document.createElement('div')
  root.className = `cheo-widget-root cheo-widget-root--${position}`
  document.body.appendChild(root)

  // 3. Create panel + bubble + chat view.
  panel = createPanel(root, position)
  const bubble = createBubble(position, () => panel?.toggle())
  root.appendChild(bubble)

  createChatView(panel, config.agentUrl)

  initialized = true
}

function handleCommand(command: string, args: unknown[]): void {
  switch (command) {
    case 'init':
      handleInit(args[0] as WidgetConfig)
      break

    case 'setContext': {
      const ctx = args[0] as ChatContext
      setContext(ctx)
      break
    }

    case 'clearContext':
      clearContext()
      break

    case 'open':
      panel?.open()
      break

    case 'close':
      panel?.close()
      break

    case 'setUser': {
      const user = args[0] as UserInfo
      setUser(user)
      break
    }

    default:
      // Unknown command — silently ignore for forward compatibility.
      break
  }
}

/* ── Public API: window.Cheo ──────────────────────────────────────────── */

/**
 * Cheo widget command interface.
 *
 * @param command - One of: 'init', 'setContext', 'clearContext', 'open', 'close', 'setUser'
 * @param args    - Command-specific arguments.
 */
export type CheoCommand = (command: string, ...args: unknown[]) => void

const Cheo: CheoCommand = (command: string, ...args: unknown[]): void => {
  // `init` is always processed immediately — it bootstraps everything.
  if (command === 'init') {
    handleInit(args[0] as WidgetConfig)
    // Replay any commands that were queued before init.
    for (const { command: cmd, args: cmdArgs } of queue) {
      handleCommand(cmd, cmdArgs)
    }
    queue.length = 0
    return
  }

  // Buffer commands until init has run.
  if (!initialized) {
    queue.push({ command, args })
    return
  }

  handleCommand(command, args)
}

/* ── Attach to window ─────────────────────────────────────────────────── */

interface CheoGlobal {
  Cheo?: CheoCommand
}

function attach(): void {
  const w = globalThis as unknown as CheoGlobal
  w.Cheo = Cheo
}

attach()
