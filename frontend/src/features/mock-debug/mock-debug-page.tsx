import { AlertTriangle, Search, Server, Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '../../components/ui/badge'
import { Button } from '../../components/ui/button'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { CompactMetrics } from '../../components/ui/compact-metrics'
import { Drawer } from '../../components/ui/drawer'
import { EmptyState } from '../../components/ui/empty-state'
import { Input } from '../../components/ui/input'
import { Select } from '../../components/ui/select'
import { Skeleton } from '../../components/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../components/ui/table'
import { PageHeader } from '../shared/page-header'
import {
  SCENARIO_COLORS, SCENARIO_LABELS,
  type MockUser, type MockCreditAccount, type MockMembership,
  type MockOrder, type MockTransaction,
} from './mock.schema'
import {
  useUsers, useUserCredit, useUserMembership, useUserOrders, useUserTransactions,
  useScenarios,
} from './mock.api'

const EMPTY: never[] = []

const statusOptions = [
  { label: 'All statuses', value: 'all' },
  { label: 'Active', value: 'active' },
  { label: 'Suspended', value: 'suspended' },
  { label: 'Blocked', value: 'blocked' },
]

const statusBadgeClass: Record<string, string> = {
  active: 'border-[var(--success)] text-[var(--success)]',
  suspended: 'border-[var(--warning)] text-[var(--warning)]',
  blocked: 'border-[var(--danger)] text-[var(--danger)]',
}

const tierBadgeClass: Record<string, string> = {
  bronze: 'border-[var(--muted)] text-[var(--muted)]',
  silver: 'border-[var(--muted)] text-[var(--muted)]',
  gold: 'border-[var(--warning)] text-[var(--warning)]',
  platinum: 'border-[var(--accent)] text-[var(--accent)]',
}

const orderStatusClass: Record<string, string> = {
  completed: 'border-[var(--success)] text-[var(--success)]',
  active: 'border-[var(--accent)] text-[var(--accent)]',
  approved: 'border-[var(--accent)] text-[var(--accent)]',
  cancelled: 'border-[var(--danger)] text-[var(--danger)]',
  defaulted: 'border-[var(--danger)] text-[var(--danger)]',
  pending: 'border-[var(--warning)] text-[var(--warning)]',
}

export function MockDebugPage() {
  const [search, setSearch] = useState('')
  const [status, setStatus] = useState('all')
  const [scenarioOnly, setScenarioOnly] = useState(false)
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null)

  const scenariosQuery = useScenarios()
  const usersQuery = useUsers({ search, status, scenarioOnly })

  const users = usersQuery.data ?? EMPTY as MockUser[]
  const scenarios = scenariosQuery.data ?? EMPTY

  const summary = useMemo(() => {
    const withScenarios = users.filter((u) => u.scenarioTags.length > 0).length
    const activeCount = users.filter((u) => u.status === 'active').length
    const totalScenarios = scenarios.reduce((sum, s) => sum + s.userCount, 0)
    return { total: users.length, withScenarios, active: activeCount, totalScenarios }
  }, [users, scenarios])

  return (
    <div>
      <PageHeader
        actions={
          <div className="flex items-center gap-2">
            <a href="http://localhost:3001/healthz" target="_blank" rel="noreferrer">
              <Button variant="secondary">
                <Server className="h-4 w-4" /> Mock API
              </Button>
            </a>
            <Button
              onClick={() => setScenarioOnly(!scenarioOnly)}
              variant={scenarioOnly ? 'primary' : 'secondary'}
            >
              <AlertTriangle className="h-4 w-4" />
              {scenarioOnly ? 'Showing problems only' : 'Show problems only'}
            </Button>
          </div>
        }
        description="Vista temporal para inspeccionar usuarios, scenarios y data del BNPL mock server (:3001). No es parte del producto."
        eyebrow="Dev Tools"
        title="Mock Debug — BNPL"
      />

      <CompactMetrics items={[
        { label: 'users', tone: 'text-[var(--accent)]', value: summary.total },
        { label: 'with anomalies', tone: 'text-[var(--warning)]', value: summary.withScenarios },
        { label: 'scenario instances', tone: 'text-[var(--danger)]', value: summary.totalScenarios },
        { label: 'active', tone: 'text-[var(--success)]', value: summary.active },
      ]} />

      {/* Scenario legend */}
      {scenarios.length > 0 ? (
        <Card className="mb-3">
          <CardHeader>
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-semibold">Scenario catalog</h2>
                <p className="text-xs text-[var(--muted)]">Click a tag to filter the table below</p>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-1.5">
              {scenarios.map((s) => (
                <button
                  className="cursor-pointer"
                  key={s.tag}
                  onClick={() => { setScenarioOnly(true); setSearch(s.users[0]?.email ?? '') }}
                  title={s.description}
                  type="button"
                >
                  <Badge className={SCENARIO_COLORS[s.tag] ?? 'border-[var(--border)]'}>
                    {SCENARIO_LABELS[s.tag] ?? s.tag} ({s.userCount})
                  </Badge>
                </button>
              ))}
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Users table */}
      <Card>
        <CardHeader className="space-y-2">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Users</h2>
              <p className="text-sm text-[var(--muted)]">50 synthetic BNPL users — click any row for full detail.</p>
            </div>
            <Badge>{users.length} visible</Badge>
          </div>
          <div className="grid gap-3 lg:grid-cols-[1fr_170px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[var(--muted)]" />
              <Input className="pl-9" onChange={(e) => setSearch(e.target.value)} placeholder="Search by name, email, ID..." value={search} />
            </div>
            <Select onChange={(e) => setStatus(e.target.value)} value={status}>
              {statusOptions.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </div>
        </CardHeader>
        <CardContent className="p-0">
          {usersQuery.isLoading ? <TableSkeleton /> : null}
          {usersQuery.isError ? (
            <div className="p-4">
              <EmptyState
                description={usersQuery.error instanceof Error ? usersQuery.error.message : 'Cannot reach the mock server.'}
                title="Mock server unreachable"
              />
            </div>
          ) : null}
          {users.length === 0 && !usersQuery.isLoading && !usersQuery.isError ? (
            <div className="p-4"><EmptyState title="No users found" description="Try a different search or clear filters." /></div>
          ) : null}
          {users.length > 0 ? (
            <div className="overflow-x-auto">
              <Table className="min-w-[900px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>User</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Scenarios</TableHead>
                    <TableHead>Created</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((user) => (
                    <TableRow
                      className="cursor-pointer hover:bg-[var(--primary-soft)]"
                      key={user.id}
                      onClick={() => setSelectedUserId(user.id)}
                    >
                      <TableCell>
                        <div className="font-medium text-[var(--foreground)]">{user.firstName} {user.lastName}</div>
                        <div className="mt-0.5 text-xs text-[var(--muted)]">{user.email}</div>
                        <div className="mt-0.5 font-mono text-[10px] text-[var(--muted)]">{user.id}</div>
                      </TableCell>
                      <TableCell>
                        <Badge className={statusBadgeClass[user.status] ?? ''}>{user.status}</Badge>
                      </TableCell>
                      <TableCell>
                        {user.scenarioTags.length > 0 ? (
                          <div className="flex flex-wrap gap-1">
                            {user.scenarioTags.map((tag) => (
                              <Badge className={SCENARIO_COLORS[tag] ?? ''} key={tag}>
                                {SCENARIO_LABELS[tag] ?? tag}
                              </Badge>
                            ))}
                          </div>
                        ) : (
                          <span className="text-xs text-[var(--muted)]">—</span>
                        )}
                      </TableCell>
                      <TableCell className="text-[var(--muted)]">{new Date(user.createdAt).toLocaleDateString()}</TableCell>
                      <TableCell className="text-right">
                        <Button onClick={(e) => { e.stopPropagation(); setSelectedUserId(user.id) }} size="sm" variant="ghost">View</Button>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>
      </Card>

      <UserDetailDrawer onClose={() => setSelectedUserId(null)} userId={selectedUserId} />
    </div>
  )
}

// ── User Detail Drawer ──────────────────────────────────────────────

function UserDetailDrawer({ userId, onClose }: { userId: string | null; onClose: () => void }) {
  const userQuery = useUsers({ search: '', status: 'all', scenarioOnly: false })
  const creditQuery = useUserCredit(userId)
  const membershipQuery = useUserMembership(userId)
  const ordersQuery = useUserOrders(userId)
  const txnsQuery = useUserTransactions(userId)

  const user: MockUser | undefined = userQuery.data?.find((u) => u.id === userId)
  const credit: MockCreditAccount | undefined = creditQuery.data
  const membership: MockMembership | undefined = membershipQuery.data
  const orders: MockOrder[] = ordersQuery.data ?? EMPTY as MockOrder[]
  const txns: MockTransaction[] = txnsQuery.data ?? EMPTY as MockTransaction[]

  const title = user ? `${user.firstName} ${user.lastName}` : 'User detail'

  return (
    <Drawer onClose={onClose} open={userId !== null} size="workspace" title={title}>
      {user ? (
        <div className="space-y-5">
          {/* Identity */}
          <section className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-full border border-[var(--border)] bg-[var(--subtle)]">
              <Users className="h-5 w-5 text-[var(--muted)]" />
            </div>
            <div>
              <div className="text-sm font-semibold">{user.firstName} {user.lastName}</div>
              <div className="text-xs text-[var(--muted)]">{user.email} · {user.phone}</div>
              <div className="mt-0.5 font-mono text-[10px] text-[var(--muted)]">{user.id}</div>
            </div>
          </section>

          {/* Badges */}
          <div className="flex flex-wrap gap-1.5">
            <Badge className={statusBadgeClass[user.status] ?? ''}>{user.status}</Badge>
            <Badge>KYC: {user.kycStatus}</Badge>
            {user.scenarioTags.map((tag) => (
              <Badge className={SCENARIO_COLORS[tag] ?? ''} key={tag}>
                ⚠ {SCENARIO_LABELS[tag] ?? tag}
              </Badge>
            ))}
          </div>

          {/* Credit + Membership */}
          <div className="grid gap-3 sm:grid-cols-2">
            {credit ? (
              <DetailCard title="Credit Account">
                <Row label="Credit limit" value={fmtMoney(credit.creditLimit)} />
                <Row label="Outstanding" value={fmtMoney(credit.outstandingBalance)} tone="text-[var(--warning)]" />
                <Row label="Available" value={fmtMoney(credit.availableCredit)} tone="text-[var(--success)]" />
                <Row label="Utilization" value={`${credit.utilizationPct}%`} />
                <Row label="APR" value={`${credit.interestRate}%`} />
                <Row label="Status" value={credit.status} />
              </DetailCard>
            ) : creditQuery.isLoading ? <Skeleton className="h-32" /> : null}
            {membership ? (
              <DetailCard title="Membership">
                <Row label="Tier" value={<Badge className={tierBadgeClass[membership.tier] ?? ''}>{membership.tier}</Badge>} />
                <Row label="Points" value={membership.pointsBalance.toLocaleString()} />
                <Row label="Next tier at" value={`${membership.tierProgress.needed.toLocaleString()} pts (${membership.tierProgress.pct}%)`} />
                <Row label="Total spent" value={fmtMoney(membership.totalSpent)} />
              </DetailCard>
            ) : membershipQuery.isLoading ? <Skeleton className="h-32" /> : null}
          </div>

          {/* Orders */}
          <section>
            <h3 className="mb-2 text-sm font-semibold">Orders ({orders.length})</h3>
            {ordersQuery.isLoading ? <Skeleton className="h-20" /> : orders.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">No orders</p>
            ) : (
              <div className="space-y-2">
                {orders.slice(0, 10).map((order) => (
                  <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3" key={order.id}>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <Badge className={orderStatusClass[order.status] ?? ''}>{order.status}</Badge>
                        <span className="text-sm font-medium">{order.merchantName}</span>
                        <span className="text-xs text-[var(--muted)]">{order.plan}</span>
                      </div>
                      <span className="text-sm font-semibold">{fmtMoney(order.totalAmount)}</span>
                    </div>
                    <div className="mt-1.5 flex items-center gap-3 text-xs text-[var(--muted)]">
                      <span className="font-mono">{order.id}</span>
                      <span>{order.items.length} item(s)</span>
                      <span>{order.installmentCount} installments</span>
                      <span>{new Date(order.createdAt).toLocaleDateString()}</span>
                    </div>
                    {order.refundRequested ? (
                      <div className="mt-2 flex items-center gap-1 text-xs text-[var(--warning)]">
                        <AlertTriangle className="h-3 w-3" /> Refund requested: {order.refundReason}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Transactions */}
          <section>
            <h3 className="mb-2 text-sm font-semibold">Recent transactions ({txns.length})</h3>
            {txnsQuery.isLoading ? <Skeleton className="h-20" /> : txns.length === 0 ? (
              <p className="text-xs text-[var(--muted)]">No transactions</p>
            ) : (
              <div className="overflow-x-auto">
                <Table className="min-w-[500px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Date</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Description</TableHead>
                      <TableHead className="text-right">Amount</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {txns.slice(0, 15).map((txn) => (
                      <TableRow key={txn.id}>
                        <TableCell className="text-[var(--muted)]">{new Date(txn.createdAt).toLocaleDateString()}</TableCell>
                        <TableCell><Badge>{txn.type}</Badge></TableCell>
                        <TableCell className="max-w-[200px] truncate text-[var(--muted)]" title={txn.description}>{txn.description}</TableCell>
                        <TableCell className={`text-right font-medium ${txn.direction === 'credit' ? 'text-[var(--success)]' : 'text-[var(--foreground)]'}`}>
                          {txn.direction === 'credit' ? '+' : '-'}{fmtMoney(txn.amount)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </section>
        </div>
      ) : null}
    </Drawer>
  )
}

// ── Helpers ─────────────────────────────────────────────────────────

function fmtMoney(cents: number): string {
  return `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

function TableSkeleton() {
  return <div className="space-y-2 p-4">{Array.from({ length: 6 }).map((_, i) => <Skeleton className="h-12 w-full" key={i} />)}</div>
}

function DetailCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded-[var(--radius)] border border-[var(--border)] bg-[var(--background)] p-3">
      <div className="mb-2 text-[10px] font-medium uppercase tracking-[0.18em] text-[var(--muted)]">{title}</div>
      <div className="space-y-1">{children}</div>
    </div>
  )
}

function Row({ label, value, tone }: { label: string; value: React.ReactNode; tone?: string }) {
  return (
    <div className="flex items-center justify-between text-xs">
      <span className="text-[var(--muted)]">{label}</span>
      <span className={tone ?? 'text-[var(--foreground)]'}>{value}</span>
    </div>
  )
}
