import { Outlet, Link, useRouterState } from '@tanstack/react-router'
import { Home, ShoppingBag, CreditCard, Wallet, User } from 'lucide-react'
import { NAV_ITEMS } from './nav'
import { cn } from '../../lib/utils'

const ICONS: Record<string, typeof Home> = {
  home: Home,
  'shopping-bag': ShoppingBag,
  'credit-card': CreditCard,
  wallet: Wallet,
  user: User,
}

export function AppShell() {
  const pathname = useRouterState({ select: (s) => s.location.pathname })

  return (
    <div className="min-h-screen bg-[var(--background)]">
      {/* Desktop sidebar */}
      <aside className="fixed left-0 top-0 z-30 hidden h-screen w-60 flex-col border-r border-[var(--border)] bg-[var(--sidebar)] md:flex">
        <div className="flex h-14 items-center gap-2 px-5">
          <span className="text-base font-semibold text-[var(--foreground)]">
            Cashea
          </span>
        </div>
        <nav className="mt-2 flex flex-col gap-0.5 px-3">
          {NAV_ITEMS.map((item) => {
            const Icon = ICONS[item.icon] ?? Home
            const active = pathname === item.href ||
              (item.href !== '/' && pathname.startsWith(item.href))
            return (
              <Link
                key={item.href}
                to={item.href}
                className={cn(
                  'flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
                  active
                    ? 'bg-[var(--primary-soft)] text-[var(--primary)]'
                    : 'text-[var(--muted)] hover:bg-[var(--subtle)] hover:text-[var(--foreground)]',
                )}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </Link>
            )
          })}
        </nav>
      </aside>

      {/* Mobile top bar */}
      <header className="sticky top-0 z-20 flex h-14 items-center justify-center border-b border-[var(--border)] bg-[var(--background)]/90 backdrop-blur md:hidden">
        <span className="text-base font-semibold text-[var(--foreground)]">
          Cashea
        </span>
      </header>

      {/* Main content */}
      <main className="pb-20 md:ml-60 md:pb-0">
        <div className="mx-auto max-w-3xl px-4 py-6 md:px-8">
          <Outlet />
        </div>
      </main>

      {/* Mobile bottom nav */}
      <nav className="fixed bottom-0 left-0 right-0 z-30 flex h-16 items-center justify-around border-t border-[var(--border)] bg-[var(--background)]/95 backdrop-blur md:hidden">
        {NAV_ITEMS.map((item) => {
          const Icon = ICONS[item.icon] ?? Home
          const active = pathname === item.href ||
            (item.href !== '/' && pathname.startsWith(item.href))
          return (
            <Link
              key={item.href}
              to={item.href}
              className={cn(
                'flex flex-col items-center gap-0.5 rounded-lg px-2.5 py-1.5 transition-colors',
                active
                  ? 'text-[var(--primary)]'
                  : 'text-[var(--muted)]',
              )}
            >
              <Icon className="h-5 w-5" />
              <span className="text-[10px] font-medium">{item.label}</span>
            </Link>
          )
        })}
      </nav>
    </div>
  )
}
