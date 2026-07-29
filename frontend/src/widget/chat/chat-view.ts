/**
 * Cheo widget — chat view controller.
 *
 * Manages in-memory chat state, renders messages into the panel body,
 * handles the send button + Enter key, shows the typing indicator during
 * streaming, renders tool calls inline, auto-scrolls, and provides
 * basic markdown rendering.
 */

import { getContext } from '../context'
import { streamMessage } from './sse-client'
import type { PanelController } from '../panel'
import type { ToolPayload } from '../types'

/* ── Types ────────────────────────────────────────────────────────────── */

interface StreamState {
  /** Reference to the current assistant message bubble element. */
  bubble: HTMLElement | null
  /** Accumulated text from deltas. */
  text: string
  /** The typing indicator element currently in the DOM (if any). */
  typingEl: HTMLElement | null
}

/* ── Factory ──────────────────────────────────────────────────────────── */

export function createChatView(
  panel: PanelController,
  agentUrl: string,
): void {
  const body = panel.body

  /* ── State ─────────────────────────────────────────────────────────── */
  let sessionId: string | null = null
  let streaming = false
  let currentAbort: AbortController | null = null
  const stream: StreamState = { bubble: null, text: '', typingEl: null }

  /* ── Welcome message ───────────────────────────────────────────────── */

  renderAssistantMessage(
    '¡Hola! Soy **Cheo**, tu asistente de soporte. ¿En qué puedo ayudarte?',
  )

  /* ── Event wiring ──────────────────────────────────────────────────── */

  // Send button.
  panel.sendBtn.addEventListener('click', handleSend)

  // Enter to send, Shift+Enter for newline.
  panel.input.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      handleSend()
    }
  })

  // Toggle send button state on input.
  panel.input.addEventListener('input', () => {
    updateSendButton()
  })

  // Focus input and scroll to bottom when panel opens.
  panel.onOpen(() => {
    requestAnimationFrame(() => {
      panel.input.focus()
      scrollToBottom(true)
    })
  })

  /* ── Send handler ──────────────────────────────────────────────────── */

  function handleSend(): void {
    const text = panel.input.value.trim()
    if (!text || streaming) return

    // Clear input.
    panel.input.value = ''
    updateSendButton()

    // Render user message.
    renderUserMessage(text)

    // Begin streaming.
    startStream(text)
  }

  /* ── Streaming ─────────────────────────────────────────────────────── */

  function startStream(message: string): void {
    streaming = true
    updateSendButton()
    panel.input.disabled = true

    // Reset stream state.
    stream.bubble = null
    stream.text = ''

    // Show typing indicator.
    showTyping()

    currentAbort = streamMessage(
      agentUrl,
      message,
      sessionId,
      getContext(),
      {
        onSession(id: string) {
          sessionId = id
        },

        onDelta(chunk: string) {
          // First delta: hide typing, create assistant bubble.
          if (!stream.bubble) {
            hideTyping()
            stream.bubble = createAssistantBubble()
          }
          stream.text += chunk
          updateBubbleContent(stream.bubble, stream.text)
          maybeScroll()
        },

        onTool(event: ToolPayload) {
          renderToolCard(event)
          maybeScroll()
        },

        onDone(fullReply: string) {
          // Ensure final content matches server's full reply.
          if (stream.text !== fullReply) {
            stream.text = fullReply
            if (!stream.bubble) {
              hideTyping()
              stream.bubble = createAssistantBubble()
            }
            updateBubbleContent(stream.bubble, stream.text)
          }
          finishStream()
        },

        onError(message: string) {
          hideTyping()
          renderErrorMessage(message)
          finishStream()
        },
      },
    )
  }

  function finishStream(): void {
    streaming = false
    stream.bubble = null
    stream.text = ''
    currentAbort = null
    panel.input.disabled = false
    updateSendButton()
    panel.input.focus()
    maybeScroll()
  }

  /* ── Typing indicator ──────────────────────────────────────────────── */

  function showTyping(): void {
    if (stream.typingEl) return

    const el = document.createElement('div')
    el.className = 'cheo-widget-typing'
    el.setAttribute('aria-label', 'Cheo está escribiendo')

    for (let i = 0; i < 3; i++) {
      const dot = document.createElement('span')
      dot.className = 'cheo-widget-typing-dot'
      el.appendChild(dot)
    }

    body.appendChild(el)
    stream.typingEl = el
    scrollToBottom(true)
  }

  function hideTyping(): void {
    if (stream.typingEl) {
      stream.typingEl.remove()
      stream.typingEl = null
    }
  }

  /* ── Message rendering ─────────────────────────────────────────────── */

  function renderUserMessage(text: string): void {
    const wrapper = document.createElement('div')
    wrapper.className = 'cheo-widget-msg cheo-widget-msg--user'

    const bubble = document.createElement('div')
    bubble.className = 'cheo-widget-msg-bubble'
    bubble.textContent = text // plain text — no markdown for user messages

    wrapper.appendChild(bubble)
    body.appendChild(wrapper)
    maybeScroll()
  }

  function createAssistantBubble(): HTMLElement {
    const wrapper = document.createElement('div')
    wrapper.className = 'cheo-widget-msg cheo-widget-msg--assistant'

    const bubble = document.createElement('div')
    bubble.className = 'cheo-widget-msg-bubble'

    wrapper.appendChild(bubble)
    body.appendChild(wrapper)
    return bubble
  }

  function updateBubbleContent(bubble: HTMLElement, text: string): void {
    bubble.innerHTML = renderMarkdown(text)
  }

  function renderAssistantMessage(text: string): void {
    const bubble = createAssistantBubble()
    updateBubbleContent(bubble, text)
  }

  function renderErrorMessage(message: string): void {
    const wrapper = document.createElement('div')
    wrapper.className = 'cheo-widget-msg cheo-widget-msg--assistant cheo-widget-msg--error'

    const bubble = document.createElement('div')
    bubble.className = 'cheo-widget-msg-bubble'
    bubble.textContent = `⚠️ ${message}`

    wrapper.appendChild(bubble)
    body.appendChild(wrapper)
  }

  function renderToolCard(event: ToolPayload): void {
    const card = document.createElement('div')
    card.className = 'cheo-widget-tool-card'

    const header = document.createElement('div')
    header.className = 'cheo-widget-tool-header'

    const badge = document.createElement('span')
    badge.className = 'cheo-widget-tool-badge'
    badge.textContent = '⚙'

    const name = document.createElement('span')
    name.className = 'cheo-widget-tool-name'
    name.textContent = event.tool

    header.appendChild(badge)
    header.appendChild(name)

    const preview = document.createElement('div')
    preview.className = 'cheo-widget-tool-preview'
    preview.textContent = formatPreview(event.output)

    card.appendChild(header)
    card.appendChild(preview)
    body.appendChild(card)
  }

  /* ── Auto-scroll ───────────────────────────────────────────────────── */

  /**
   * Scroll to bottom only if the user is within 100px of the bottom,
   * so we don't yank the view when they're reading older messages.
   */
  function maybeScroll(): void {
    const threshold = 100
    const distanceFromBottom =
      body.scrollHeight - body.scrollTop - body.clientHeight
    if (distanceFromBottom <= threshold) {
      scrollToBottom(false)
    }
  }

  function scrollToBottom(force: boolean): void {
    if (force || isNearBottom()) {
      body.scrollTop = body.scrollHeight
    }
  }

  function isNearBottom(): boolean {
    return (
      body.scrollHeight - body.scrollTop - body.clientHeight <= 100
    )
  }

  /* ── Input helpers ─────────────────────────────────────────────────── */

  function updateSendButton(): void {
    const hasText = panel.input.value.trim().length > 0
    panel.sendBtn.disabled = !hasText || streaming
  }

  /* ── Expose abort for cleanup ──────────────────────────────────────── */
  // Attach cleanup so the widget can abort on page unload.
  panel.element.addEventListener('cheo:destroy', () => {
    currentAbort?.abort()
  })
}

/* ── Module-level helpers ─────────────────────────────────────────────── */

/**
 * Format a tool output into a preview string.
 */
function formatPreview(output: unknown): string {
  if (output === null) return '(sin resultado)'
  if (typeof output === 'string') return output
  try {
    const json = JSON.stringify(output, null, 2)
    return json.length > 200 ? `${json.slice(0, 200)}…` : json
  } catch {
    return String(output)
  }
}

/* ── Markdown ─────────────────────────────────────────────────────────── */

/**
 * Basic markdown rendering:
 *  1. Escape HTML to prevent injection.
 *  2. Inline code spans (`` `code` ``).
 *  3. Bold (`**text**`).
 *  4. Line breaks (`\n` → `<br>`).
 *
 * No external library needed.
 */
function renderMarkdown(text: string): string {
  const escaped = escapeHtml(text)

  return (
    escaped
      // Code spans first (so ** inside code isn't processed as bold).
      .replace(
        /`([^`]+)`/g,
        '<code>$1</code>',
      )
      // Bold.
      .replace(
        /\*\*([^*]+)\*\*/g,
        '<strong>$1</strong>',
      )
      // Line breaks.
      .replace(/\n/g, '<br>')
  )
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}
