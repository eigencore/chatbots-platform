/**
 * Cheo widget — floating bubble button.
 *
 * Creates the DOM element, attaches a click handler, and returns it.
 */

import type { WidgetPosition } from './types'

const SVG_NAMESPACE = 'http://www.w3.org/2000/svg'

/**
 * Create the chat bubble button.
 *
 * @param position  Where to anchor the bubble on screen.
 * @param onClick   Called when the user clicks the bubble.
 * @returns         The bubble `<button>` element (ready to append).
 */
export function createBubble(
  position: WidgetPosition,
  onClick: () => void,
): HTMLButtonElement {
  const bubble = document.createElement('button')
  bubble.className = `cheo-widget-bubble cheo-widget-bubble--${position} cheo-widget-bubble--pulse`
  bubble.setAttribute('aria-label', 'Abrir chat de soporte')
  bubble.setAttribute('type', 'button')

  // Chat icon (white SVG)
  const icon = createSvgIcon(
    'M12 3C6.477 3 2 6.806 2 11.5c0 2.098.884 4.014 2.354 5.5L3 22l5.331-1.55A11.3 11.3 0 0 0 12 20c5.523 0 10-3.806 10-8.5S17.523 3 12 3Z',
  )
  icon.classList.add('cheo-widget-bubble-icon')
  bubble.appendChild(icon)

  bubble.addEventListener('click', () => {
    // Remove pulse class after first interaction.
    bubble.classList.remove('cheo-widget-bubble--pulse')
    onClick()
  })

  return bubble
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
