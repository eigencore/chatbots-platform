/**
 * Cheo widget — in-memory context + user state container.
 *
 * Session-scoped: resets on every page load (no persistence).
 */

import type { ChatContext, ContextStore, UserInfo } from './types'

/* ── State ────────────────────────────────────────────────────────────── */

const store: ContextStore = {
  page: null,
  pageData: null,
  userId: null,
  app: null,
}

let user: UserInfo | null = null

/* ── Context API ──────────────────────────────────────────────────────── */

export function getContext(): ContextStore {
  return { ...store }
}

export function setContext(ctx: ChatContext): void {
  // Merge — only update fields that are explicitly provided.
  if (ctx.page !== undefined) store.page = ctx.page
  if (ctx.pageData !== undefined) store.pageData = ctx.pageData
  if (ctx.userId !== undefined) store.userId = ctx.userId
  if (ctx.app !== undefined) store.app = ctx.app
}

export function clearContext(): void {
  store.page = null
  store.pageData = null
  store.userId = null
  store.app = null
}

/* ── User API ─────────────────────────────────────────────────────────── */

export function getUser(): UserInfo | null {
  return user
}

export function setUser(u: UserInfo): void {
  user = u
}
