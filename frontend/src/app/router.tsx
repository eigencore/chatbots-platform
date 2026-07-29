import {
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  redirect,
} from '@tanstack/react-router'
import { AppShell } from '../components/layout/app-shell'
import { LoginPage } from '../features/auth/login-page'
import { DashboardPage } from '../features/dashboard/dashboard-page'
import { OrdersPage } from '../features/orders/orders-page'
import { OrderDetailPage } from '../features/orders/order-detail-page'
import { PaymentsPage } from '../features/payments/payments-page'
import { CreditPage } from '../features/credit/credit-page'
import { ProfilePage } from '../features/profile/profile-page'

function isAuthenticated(): boolean {
  try {
    return !!localStorage.getItem('bnpl_token')
  } catch {
    return false
  }
}

const rootRoute = createRootRoute({
  component: () => <Outlet />,
})

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/login',
  beforeLoad: () => {
    // Already logged in → go to dashboard.
    if (isAuthenticated()) {
      throw redirect({ to: '/' })
    }
  },
  component: LoginPage,
})

const shellRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: 'shell',
  // Auth guard: every route under the shell requires a token.
  beforeLoad: () => {
    if (!isAuthenticated()) {
      throw redirect({ to: '/login' })
    }
  },
  component: AppShell,
})

const dashboardRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/',
  component: DashboardPage,
})

const ordersRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/orders',
  component: OrdersPage,
})

const orderDetailRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/orders/$orderId',
  component: OrderDetailPage,
})

const paymentsRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/payments',
  component: PaymentsPage,
})

const creditRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/credit',
  component: CreditPage,
})

const profileRoute = createRoute({
  getParentRoute: () => shellRoute,
  path: '/profile',
  component: ProfilePage,
})

const routeTree = rootRoute.addChildren([
  loginRoute,
  shellRoute.addChildren([
    dashboardRoute,
    ordersRoute,
    orderDetailRoute,
    paymentsRoute,
    creditRoute,
    profileRoute,
  ]),
])

export const router = createRouter({
  routeTree,
  defaultPreload: 'intent',
})

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
