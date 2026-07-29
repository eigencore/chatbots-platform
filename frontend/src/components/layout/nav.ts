/** Navigation items shared between sidebar (desktop) and bottom bar (mobile). */
export interface NavItem {
  label: string
  href: string
  icon: string
}

export const NAV_ITEMS: NavItem[] = [
  { label: 'Home', href: '/', icon: 'home' },
  { label: 'Compras', href: '/orders', icon: 'shopping-bag' },
  { label: 'Pagos', href: '/payments', icon: 'credit-card' },
  { label: 'Crédito', href: '/credit', icon: 'wallet' },
  { label: 'Perfil', href: '/profile', icon: 'user' },
]
