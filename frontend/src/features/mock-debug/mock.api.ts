import { useQuery } from '@tanstack/react-query'
import { mockFetch } from './mock-client'
import {
  MockUser, MockCreditAccount, MockMembership, MockOrder,
  MockInstallment, MockTransaction, MockShipment, MockScenario,
  paginated,
} from './mock.schema'

// ── Scenarios ───────────────────────────────────────────────────────
export function useScenarios() {
  return useQuery({
    queryKey: ['mock', 'scenarios'],
    queryFn: async () => {
      const res = await mockFetch<{ data: unknown[] }>('/api/v1/scenarios')
      return res.data.map((item) => MockScenario.parse(item))
    },
  })
}

// ── Users ───────────────────────────────────────────────────────────
type UserFilters = { search?: string; status?: string; scenarioOnly?: boolean }

export function useUsers(filters: UserFilters) {
  return useQuery({
    queryKey: ['mock', 'users', filters],
    queryFn: async () => {
      const params = new URLSearchParams()
      if (filters.search) params.set('search', filters.search)
      if (filters.status && filters.status !== 'all') params.set('status', filters.status)
      if (filters.scenarioOnly) params.set('scenario', 'true')
      params.set('limit', '50')
      const res = await mockFetch<unknown>(`/api/v1/users?${params}`)
      return paginated(MockUser).parse(res).data
    },
  })
}

export function useUser(userId: string | null) {
  return useQuery({
    queryKey: ['mock', 'users', userId],
    queryFn: async () => MockUser.parse(await mockFetch<unknown>(`/api/v1/users/${userId}`)),
    enabled: userId !== null,
  })
}

// ── User detail data ────────────────────────────────────────────────
export function useUserCredit(userId: string | null) {
  return useQuery({
    queryKey: ['mock', 'users', userId, 'credit'],
    queryFn: async () => MockCreditAccount.parse(await mockFetch<unknown>(`/api/v1/users/${userId}/credit`)),
    enabled: userId !== null,
  })
}

export function useUserMembership(userId: string | null) {
  return useQuery({
    queryKey: ['mock', 'users', userId, 'membership'],
    queryFn: async () => MockMembership.parse(await mockFetch<unknown>(`/api/v1/users/${userId}/membership`)),
    enabled: userId !== null,
  })
}

export function useUserOrders(userId: string | null) {
  return useQuery({
    queryKey: ['mock', 'users', userId, 'orders'],
    queryFn: async () => {
      const res = await mockFetch<unknown>(`/api/v1/users/${userId}/orders?limit=50`)
      return paginated(MockOrder).parse(res).data
    },
    enabled: userId !== null,
  })
}

export function useUserTransactions(userId: string | null) {
  return useQuery({
    queryKey: ['mock', 'users', userId, 'transactions'],
    queryFn: async () => {
      const res = await mockFetch<unknown>(`/api/v1/users/${userId}/transactions?limit=50`)
      return paginated(MockTransaction).parse(res).data
    },
    enabled: userId !== null,
  })
}

export function useOrderInstallments(orderId: string | null) {
  return useQuery({
    queryKey: ['mock', 'orders', orderId, 'installments'],
    queryFn: async () => {
      const res = await mockFetch<unknown>(`/api/v1/orders/${orderId}/installments`)
      const obj = res as { data: unknown[] }
      return obj.data.map((item) => MockInstallment.parse(item))
    },
    enabled: orderId !== null,
  })
}

export function useOrderShipment(orderId: string | null) {
  return useQuery({
    queryKey: ['mock', 'orders', orderId, 'shipment'],
    queryFn: async () => MockShipment.parse(await mockFetch<unknown>(`/api/v1/orders/${orderId}/shipment`)),
    enabled: orderId !== null,
  })
}
