/**
 * Cheo widget — all CSS as a single template string.
 *
 * Every class is prefixed `cheo-widget-` for isolation.
 * Returns a function so the string is lazily evaluated.
 */

export function getStyles(): string {
  return `
/* ════════════════════════════════════════════════════════════════════
   Cheo widget styles
   ════════════════════════════════════════════════════════════════════ */

/* ── CSS custom properties ────────────────────────────────────────────── */

.cheo-widget-root {
  --cheo-primary: #2563eb;
  --cheo-primary-hover: #1d4ed8;
  --cheo-primary-soft: #dbeafe;
  --cheo-bg-body: #f1f5f9;
  --cheo-card: #ffffff;
  --cheo-text: #1e293b;
  --cheo-text-muted: #64748b;
  --cheo-text-inverse: #ffffff;
  --cheo-border: #e2e8f0;
  --cheo-error: #dc2626;
  --cheo-error-bg: #fef2f2;
  --cheo-error-border: #fecaca;
  --cheo-shadow: 0 8px 32px rgba(0, 0, 0, 0.18);
  --cheo-shadow-lg: 0 16px 48px rgba(0, 0, 0, 0.25);
  --cheo-radius: 16px;
  --cheo-radius-sm: 12px;
  --cheo-header-h: 60px;
  --cheo-footer-h: 64px;
  --cheo-transition: 0.3s cubic-bezier(0.4, 0, 0.2, 1);
  --cheo-z: 2147483000;

  all: initial;
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  z-index: var(--cheo-z);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto,
    "Helvetica Neue", Arial, sans-serif;
  font-size: 15px;
  line-height: 1.5;
  color: var(--cheo-text);
  box-sizing: border-box;
}

.cheo-widget-root *,
.cheo-widget-root *::before,
.cheo-widget-root *::after {
  box-sizing: border-box;
  margin: 0;
  padding: 0;
}

/* ── Bubble ───────────────────────────────────────────────────────────── */

.cheo-widget-bubble {
  position: fixed;
  width: 64px;
  height: 64px;
  border: none;
  border-radius: 50%;
  background-color: var(--cheo-primary);
  cursor: pointer;
  box-shadow: 0 4px 16px rgba(37, 99, 235, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: var(--cheo-z);
  transition: transform 0.2s ease, box-shadow 0.2s ease, opacity var(--cheo-transition);
  -webkit-tap-highlight-color: transparent;
}

.cheo-widget-bubble:hover {
  transform: scale(1.08);
  box-shadow: 0 6px 24px rgba(37, 99, 235, 0.5);
}

.cheo-widget-bubble:active {
  transform: scale(0.95);
}

.cheo-widget-bubble:focus-visible {
  outline: 3px solid var(--cheo-primary-soft);
  outline-offset: 2px;
}

.cheo-widget-bubble--bottom-right {
  right: 24px;
  bottom: 24px;
}

.cheo-widget-bubble--bottom-left {
  left: 24px;
  bottom: 24px;
}

.cheo-widget-bubble-icon {
  width: 28px;
  height: 28px;
  color: var(--cheo-text-inverse);
  flex-shrink: 0;
}

/* Pulse on first load */
@keyframes cheo-widget-pulse {
  0% {
    transform: scale(0);
    opacity: 0;
  }
  60% {
    transform: scale(1.15);
    opacity: 1;
  }
  100% {
    transform: scale(1);
  }
}

@keyframes cheo-widget-ring {
  0% {
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0.5);
  }
  70% {
    box-shadow: 0 0 0 16px rgba(37, 99, 235, 0);
  }
  100% {
    box-shadow: 0 0 0 0 rgba(37, 99, 235, 0);
  }
}

.cheo-widget-bubble--pulse {
  animation: cheo-widget-pulse 0.5s ease-out, cheo-widget-ring 1.5s ease-out 0.5s;
}

/* Hide bubble when panel is open */
.cheo-widget-root--open .cheo-widget-bubble {
  opacity: 0;
  pointer-events: none;
  transform: scale(0);
}

/* ── Backdrop (mobile) ────────────────────────────────────────────────── */

.cheo-widget-backdrop {
  position: fixed;
  top: 0;
  left: 0;
  width: 100vw;
  height: 100vh;
  background-color: rgba(0, 0, 0, 0.5);
  z-index: calc(var(--cheo-z) + 1);
  opacity: 0;
  visibility: hidden;
  transition: opacity var(--cheo-transition), visibility var(--cheo-transition);
}

.cheo-widget-root--open .cheo-widget-backdrop {
  opacity: 1;
  visibility: visible;
}

/* ── Panel ────────────────────────────────────────────────────────────── */

.cheo-widget-panel {
  position: fixed;
  display: flex;
  flex-direction: column;
  background-color: var(--cheo-bg-body);
  box-shadow: var(--cheo-shadow-lg);
  overflow: hidden;
  z-index: calc(var(--cheo-z) + 2);
  opacity: 0;
  visibility: hidden;
  transform: translateY(40px);
  transition: opacity var(--cheo-transition), transform var(--cheo-transition),
    visibility var(--cheo-transition);
}

.cheo-widget-root--open .cheo-widget-panel {
  opacity: 1;
  visibility: visible;
  transform: translateY(0);
}

/* Desktop panel positioning + sizing */
.cheo-widget-panel--bottom-right {
  right: 24px;
  bottom: 24px;
  width: 480px;
  height: 85vh;
  min-height: 600px;
  max-height: 800px;
  border-radius: var(--cheo-radius);
}

.cheo-widget-panel--bottom-left {
  left: 24px;
  bottom: 24px;
  width: 480px;
  height: 85vh;
  min-height: 600px;
  max-height: 800px;
  border-radius: var(--cheo-radius);
}

/* Mobile: near full-screen */
@media (max-width: 767px) {
  .cheo-widget-panel,
  .cheo-widget-panel--bottom-right,
  .cheo-widget-panel--bottom-left {
    left: 0;
    right: 0;
    bottom: 0;
    top: 0;
    width: 100vw;
    height: 100dvh;
    min-height: 0;
    max-height: none;
    border-radius: 0;
  }

  .cheo-widget-bubble,
  .cheo-widget-bubble--bottom-right,
  .cheo-widget-bubble--bottom-left {
    width: 56px;
    height: 56px;
    right: 16px;
    bottom: 16px;
  }

  .cheo-widget-bubble--bottom-left {
    left: 16px;
    right: auto;
  }

  .cheo-widget-bubble-icon {
    width: 24px;
    height: 24px;
  }
}

/* ── Header ───────────────────────────────────────────────────────────── */

.cheo-widget-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: var(--cheo-header-h);
  min-height: var(--cheo-header-h);
  padding: 0 16px;
  background-color: var(--cheo-primary);
  color: var(--cheo-text-inverse);
}

.cheo-widget-header-text {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.cheo-widget-header-title {
  font-size: 16px;
  font-weight: 700;
  line-height: 1.2;
}

.cheo-widget-header-subtitle {
  font-size: 12px;
  font-weight: 400;
  opacity: 0.85;
  line-height: 1.2;
}

.cheo-widget-close-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 8px;
  background-color: transparent;
  color: var(--cheo-text-inverse);
  cursor: pointer;
  transition: background-color 0.2s ease;
  -webkit-tap-highlight-color: transparent;
}

.cheo-widget-close-btn:hover {
  background-color: rgba(255, 255, 255, 0.15);
}

.cheo-widget-close-btn:focus-visible {
  outline: 2px solid var(--cheo-text-inverse);
  outline-offset: 2px;
}

.cheo-widget-close-icon {
  width: 20px;
  height: 20px;
}

/* ── Body ─────────────────────────────────────────────────────────────── */

.cheo-widget-body {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  scroll-behavior: smooth;
}

/* Custom scrollbar */
.cheo-widget-body::-webkit-scrollbar {
  width: 6px;
}

.cheo-widget-body::-webkit-scrollbar-track {
  background: transparent;
}

.cheo-widget-body::-webkit-scrollbar-thumb {
  background-color: var(--cheo-border);
  border-radius: 3px;
}

.cheo-widget-body::-webkit-scrollbar-thumb:hover {
  background-color: var(--cheo-text-muted);
}

.cheo-widget-body {
  scrollbar-width: thin;
  scrollbar-color: var(--cheo-border) transparent;
}

/* ── Messages ─────────────────────────────────────────────────────────── */

.cheo-widget-msg {
  display: flex;
  max-width: 80%;
}

.cheo-widget-msg--user {
  align-self: flex-end;
  justify-content: flex-end;
}

.cheo-widget-msg--assistant {
  align-self: flex-start;
  justify-content: flex-start;
}

.cheo-widget-msg-bubble {
  padding: 10px 14px;
  border-radius: var(--cheo-radius-sm);
  font-size: 14px;
  line-height: 1.5;
  word-wrap: break-word;
  overflow-wrap: break-word;
  word-break: break-word;
}

.cheo-widget-msg--user .cheo-widget-msg-bubble {
  background-color: var(--cheo-primary-soft);
  color: var(--cheo-text);
  border-bottom-right-radius: 4px;
}

.cheo-widget-msg--assistant .cheo-widget-msg-bubble {
  background-color: var(--cheo-card);
  color: var(--cheo-text);
  border: 1px solid var(--cheo-border);
  border-bottom-left-radius: 4px;
}

.cheo-widget-msg--error .cheo-widget-msg-bubble {
  background-color: var(--cheo-error-bg);
  color: var(--cheo-error);
  border: 1px solid var(--cheo-error-border);
  border-radius: var(--cheo-radius-sm);
}

/* Inline elements within messages */
.cheo-widget-msg-bubble strong {
  font-weight: 700;
}

.cheo-widget-msg-bubble code {
  font-family: ui-monospace, "SF Mono", Monaco, "Cascadia Code", monospace;
  font-size: 0.875em;
  background-color: rgba(0, 0, 0, 0.06);
  padding: 2px 5px;
  border-radius: 4px;
}

.cheo-widget-msg-bubble br {
  display: block;
  content: "";
  margin-top: 2px;
}

/* ── Tool cards ───────────────────────────────────────────────────────── */

.cheo-widget-tool-card {
  align-self: stretch;
  width: 100%;
  padding: 10px 12px;
  background-color: var(--cheo-card);
  border: 1px solid var(--cheo-border);
  border-left: 3px solid var(--cheo-primary);
  border-radius: 8px;
  font-size: 12px;
}

.cheo-widget-tool-header {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-bottom: 4px;
}

.cheo-widget-tool-name {
  font-weight: 600;
  color: var(--cheo-text);
}

.cheo-widget-tool-badge {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 16px;
  height: 16px;
  color: var(--cheo-primary);
  flex-shrink: 0;
}

.cheo-widget-tool-preview {
  color: var(--cheo-text-muted);
  font-family: ui-monospace, "SF Mono", Monaco, "Cascadia Code", monospace;
  font-size: 11px;
  white-space: pre-wrap;
  word-break: break-all;
  max-height: 80px;
  overflow: hidden;
  text-overflow: ellipsis;
}

/* ── Typing indicator ─────────────────────────────────────────────────── */

.cheo-widget-typing {
  align-self: flex-start;
  display: flex;
  align-items: center;
  gap: 5px;
  padding: 12px 16px;
  background-color: var(--cheo-card);
  border: 1px solid var(--cheo-border);
  border-radius: var(--cheo-radius-sm);
  border-bottom-left-radius: 4px;
}

.cheo-widget-typing-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  background-color: var(--cheo-text-muted);
  animation: cheo-widget-typing-bounce 1.4s infinite ease-in-out;
}

.cheo-widget-typing-dot:nth-child(1) {
  animation-delay: 0s;
}

.cheo-widget-typing-dot:nth-child(2) {
  animation-delay: 0.2s;
}

.cheo-widget-typing-dot:nth-child(3) {
  animation-delay: 0.4s;
}

@keyframes cheo-widget-typing-bounce {
  0%, 60%, 100% {
    transform: translateY(0);
    opacity: 0.4;
  }
  30% {
    transform: translateY(-6px);
    opacity: 1;
  }
}

/* ── Footer ───────────────────────────────────────────────────────────── */

.cheo-widget-footer {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  height: var(--cheo-footer-h);
  min-height: var(--cheo-footer-h);
  background-color: var(--cheo-card);
  border-top: 1px solid var(--cheo-border);
}

.cheo-widget-input {
  flex: 1;
  border: 1px solid var(--cheo-border);
  border-radius: var(--cheo-radius-sm);
  padding: 10px 12px;
  font-size: 14px;
  font-family: inherit;
  line-height: 1.5;
  resize: none;
  outline: none;
  background-color: var(--cheo-bg-body);
  color: var(--cheo-text);
  height: 44px;
  min-height: 44px;
  max-height: 44px;
  overflow-y: auto;
  transition: border-color 0.2s ease;
}

.cheo-widget-input::placeholder {
  color: var(--cheo-text-muted);
}

.cheo-widget-input:focus {
  border-color: var(--cheo-primary);
  background-color: var(--cheo-card);
}

.cheo-widget-input:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.cheo-widget-send-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  flex-shrink: 0;
  border: none;
  border-radius: var(--cheo-radius-sm);
  background-color: var(--cheo-primary);
  color: var(--cheo-text-inverse);
  cursor: pointer;
  transition: background-color 0.2s ease, opacity 0.2s ease;
  -webkit-tap-highlight-color: transparent;
}

.cheo-widget-send-btn:hover {
  background-color: var(--cheo-primary-hover);
}

.cheo-widget-send-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.cheo-widget-send-btn:focus-visible {
  outline: 2px solid var(--cheo-primary);
  outline-offset: 2px;
}

.cheo-widget-send-icon {
  width: 20px;
  height: 20px;
}

/* ── Empty state ──────────────────────────────────────────────────────── */

.cheo-widget-empty {
  text-align: center;
  color: var(--cheo-text-muted);
  font-size: 13px;
  padding: 40px 20px;
}
`
}
