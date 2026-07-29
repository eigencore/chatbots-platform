/**
 * Cheo widget — chat panel.
 *
 * Creates the full panel DOM (header, body, footer) and the mobile backdrop.
 * Manages open/close transitions and exposes element references + callbacks
 * for the chat-view to use.
 */

import type { WidgetPosition } from './types'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/* ── Public interface ─────────────────────────────────────────────────── */

export interface PanelController {
  /** The panel container element. */
  readonly element: HTMLElement
  /** The mobile backdrop overlay element. */
  readonly backdrop: HTMLElement
  /** Scrollable chat messages container. */
  readonly body: HTMLElement
  /** Text input element. */
  readonly input: HTMLTextAreaElement
  /** Send button element. */
  readonly sendBtn: HTMLButtonElement
  /** Open the panel. */
  open(): void
  /** Close the panel. */
  close(): void
  /** Toggle the panel open/closed. */
  toggle(): void
  /** Returns whether the panel is currently open. */
  isOpen(): boolean
  /** Register a callback fired when the panel opens. */
  onOpen(cb: () => void): void
  /** Register a callback fired when the panel closes. */
  onClose(cb: () => void): void
}

/* ── Factory ──────────────────────────────────────────────────────────── */

export function createPanel(
  root: HTMLElement,
  position: WidgetPosition,
): PanelController {
  let open = false
  const openCallbacks: Array<() => void> = []
  const closeCallbacks: Array<() => void> = []

  /* ── Backdrop ──────────────────────────────────────────────────────── */

  const backdrop = document.createElement('div')
  backdrop.className = 'cheo-widget-backdrop'
  backdrop.setAttribute('aria-hidden', 'true')

  /* ── Panel container ───────────────────────────────────────────────── */

  const panel = document.createElement('section')
  panel.className = `cheo-widget-panel cheo-widget-panel--${position}`
  panel.setAttribute('role', 'dialog')
  panel.setAttribute('aria-label', 'Chat de soporte Cheo')
  panel.setAttribute('aria-modal', 'false')

  /* ── Header ────────────────────────────────────────────────────────── */

  const header = document.createElement('header')
  header.className = 'cheo-widget-header'

  const headerText = document.createElement('div')
  headerText.className = 'cheo-widget-header-text'

  const title = document.createElement('span')
  title.className = 'cheo-widget-header-title'
  title.textContent = 'Soporte'

  const subtitle = document.createElement('span')
  subtitle.className = 'cheo-widget-header-subtitle'
  subtitle.textContent = 'Cheo'

  headerText.appendChild(title)
  headerText.appendChild(subtitle)

  const closeBtn = document.createElement('button')
  closeBtn.className = 'cheo-widget-close-btn'
  closeBtn.setAttribute('type', 'button')
  closeBtn.setAttribute('aria-label', 'Cerrar chat')

  const closeIcon = createSvgIcon('M18 6 6 18M6 6l12 12')
  closeIcon.classList.add('cheo-widget-close-icon')
  closeBtn.appendChild(closeIcon)

  header.appendChild(headerText)
  header.appendChild(closeBtn)

  /* ── Body ──────────────────────────────────────────────────────────── */

  const body = document.createElement('div')
  body.className = 'cheo-widget-body'
  body.setAttribute('role', 'log')
  body.setAttribute('aria-live', 'polite')

  /* ── Footer ────────────────────────────────────────────────────────── */

  const footer = document.createElement('footer')
  footer.className = 'cheo-widget-footer'

  const input = document.createElement('textarea')
  input.className = 'cheo-widget-input'
  input.setAttribute('rows', '1')
  input.setAttribute('placeholder', 'Escribe tu mensaje...')
  input.setAttribute('aria-label', 'Mensaje')

  const sendBtn = document.createElement('button')
  sendBtn.className = 'cheo-widget-send-btn'
  sendBtn.setAttribute('type', 'button')
  sendBtn.setAttribute('aria-label', 'Enviar mensaje')
  sendBtn.disabled = true

  const sendIcon = createSvgIcon('M22 2 11 13M22 2l-7 20-4-9-9-4 20-7Z')
  sendIcon.classList.add('cheo-widget-send-icon')
  sendBtn.appendChild(sendIcon)

  footer.appendChild(input)
  footer.appendChild(sendBtn)

  /* ── Assemble ──────────────────────────────────────────────────────── */

  panel.appendChild(header)
  panel.appendChild(body)
  panel.appendChild(footer)

  root.appendChild(backdrop)
  root.appendChild(panel)

  /* ── Open / close ──────────────────────────────────────────────────── */

  function doOpen(): void {
    if (open) return
    open = true
    root.classList.add('cheo-widget-root--open')
    for (const cb of openCallbacks) cb()
  }

  function doClose(): void {
    if (!open) return
    open = false
    root.classList.remove('cheo-widget-root--open')
    for (const cb of closeCallbacks) cb()
  }

  /* ── Event wiring ──────────────────────────────────────────────────── */

  closeBtn.addEventListener('click', doClose)
  backdrop.addEventListener('click', doClose)

  // Esc key closes the panel.
  document.addEventListener('keydown', (e: KeyboardEvent) => {
    if (e.key === 'Escape' && open) doClose()
  })

  return {
    element: panel,
    backdrop,
    body,
    input,
    sendBtn,
    open: doOpen,
    close: doClose,
    toggle() {
      if (open) doClose()
      else doOpen()
    },
    isOpen() {
      return open
    },
    onOpen(cb) {
      openCallbacks.push(cb)
    },
    onClose(cb) {
      closeCallbacks.push(cb)
    },
  }
}

/* ── Helpers ──────────────────────────────────────────────────────────── */

function createSvgIcon(pathD: string): SVGElement {
  const svg = document.createElementNS(SVG_NAMESPACE, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('fill', 'none')
  svg.setAttribute('stroke', 'currentColor')
  svg.setAttribute('stroke-width', '2')
  svg.setAttribute('stroke-linecap', 'round')
  svg.setAttribute('stroke-linejoin', 'round')

  const path = document.createElementNS(SVG_NAMESPACE, 'path')
  path.setAttribute('d', pathD)
  svg.appendChild(path)

  return svg
}
