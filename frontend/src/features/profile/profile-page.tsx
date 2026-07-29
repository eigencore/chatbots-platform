import { useEffect } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import {
  User as UserIcon,
  Crown,
  CreditCard,
  MapPin,
  LogOut,
  Star,
  Banknote,
  Award,
  ShieldCheck,
} from 'lucide-react'
import { useAuth } from '../auth/auth-context'
import { fetchProfile } from './profile.api'
import { Card, CardContent, CardHeader } from '../../components/ui/card'
import { Button } from '../../components/ui/button'
import { Badge } from '../../components/ui/badge'
import { Skeleton } from '../../components/ui/skeleton'
import { EmptyState } from '../../components/ui/empty-state'
import { formatCents } from '../../components/shared/money'
import { formatDate } from '../../components/shared/date'
import { cn } from '../../lib/utils'
import type { PaymentMethod, Address, Tier } from './profile.api'

const TIER_STYLES: Record<Tier, string> = {
  bronze: 'border-[#cd7f32] text-[#cd7f32]',
  silver: 'border-[var(--muted)] text-[var(--muted)]',
  gold: 'border-[var(--warning)] text-[var(--warning)]',
  platinum: 'border-[var(--accent)] text-[var(--accent)]',
}

const KYC_STYLES: Record<string, string> = {
  verified: 'border-[var(--success)] text-[var(--success)]',
  pending: 'border-[var(--warning)] text-[var(--warning)]',
  unverified: 'border-[var(--muted)] text-[var(--muted)]',
  rejected: 'border-[var(--danger)] text-[var(--danger)]',
}

function initials(first: string, last: string): string {
  return `${first.charAt(0)}${last.charAt(0)}`.toUpperCase()
}

function brandIcon(brand: string | null) {
  if (!brand) return CreditCard
  return CreditCard // brand-specific styling via text label
}

function PaymentMethodRow({ pm }: { pm: PaymentMethod }) {
  const Icon = pm.type === 'card' ? brandIcon(pm.brand) : Banknote

  return (
    <div className="flex items-center gap-3 py-2.5">
      <div className="flex h-9 w-12 items-center justify-center rounded-md border border-[var(--border)] bg-[var(--subtle)]">
        <Icon className="h-4 w-4 text-[var(--muted)]" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-1.5">
          <p className="truncate text-xs font-medium">
            {pm.type === 'card'
              ? (pm.brand ? pm.brand.charAt(0).toUpperCase() + pm.brand.slice(1) : 'Tarjeta')
              : pm.bankName ?? 'Cuenta bancaria'}
          </p>
          {pm.isDefault && (
            <Badge className="border-[var(--primary)] text-[var(--primary)]">
              Predeterminado
            </Badge>
          )}
        </div>
        <p className="text-[11px] text-[var(--muted)]">
          {pm.type === 'card'
            ? `•••• ${pm.last4}${pm.expiryMonth ? ` · ${String(pm.expiryMonth).padStart(2, '0')}/${pm.expiryYear}` : ''}`
            : `•••• ${pm.last4}`}
        </p>
      </div>
    </div>
  )
}

function AddressRow({ addr }: { addr: Address }) {
  return (
    <div className="py-2.5">
      <div className="flex items-center gap-1.5">
        <Badge
          className={cn(
            'uppercase',
            addr.type === 'shipping'
              ? 'border-[var(--accent)] text-[var(--accent)]'
              : 'border-[var(--primary)] text-[var(--primary)]',
          )}
        >
          {addr.type === 'shipping' ? 'Envío' : 'Facturación'}
        </Badge>
        {addr.isDefault && (
          <Badge className="border-[var(--muted)] text-[var(--muted)]">
            Predeterminado
          </Badge>
        )}
      </div>
      <p className="mt-1.5 text-xs leading-5">
        {addr.line1}
        {addr.line2 ? `, ${addr.line2}` : ''}
        <br />
        {addr.city}, {addr.state} {addr.zip}
        <br />
        {addr.country}
      </p>
    </div>
  )
}

export function ProfilePage() {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  const { data: profile, isLoading, isError } = useQuery({
    queryKey: ['profile', user?.id],
    queryFn: () => fetchProfile(user!.id),
    enabled: !!user,
  })

  useEffect(() => {
    if (!user) return
    window.Cheo?.('setContext', {
      userId: user.id,
      page: 'profile',
      pageData: {
        kycStatus: user.kycStatus,
        tier: profile?.membership.tier,
        pointsBalance: profile?.membership.pointsBalance,
      },
    })
  }, [user, profile])

  function handleLogout() {
    logout()
    navigate({ to: '/login' })
  }

  if (!user) return null

  if (isLoading) return <ProfileSkeleton />

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <UserIcon className="h-5 w-5 text-[var(--primary)]" />
        <h1 className="text-lg font-semibold">Perfil</h1>
      </div>

      {/* ── User info card ───────────────────────────────────────────── */}
      <Card>
        <CardContent className="flex items-center gap-4 p-4">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-[var(--primary-soft)] text-lg font-bold text-[var(--primary)]">
            {initials(user.firstName, user.lastName)}
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">
              {user.firstName} {user.lastName}
            </h2>
            <p className="truncate text-xs text-[var(--muted)]">{user.email}</p>
            <p className="truncate text-xs text-[var(--muted)]">{user.phone}</p>
            <div className="mt-1.5 flex items-center gap-1.5">
              <Badge
                className={cn(
                  'flex items-center gap-1 capitalize',
                  KYC_STYLES[user.kycStatus] ?? '',
                )}
              >
                <ShieldCheck className="h-3 w-3" />
                KYC {user.kycStatus}
              </Badge>
            </div>
          </div>
        </CardContent>
      </Card>

      {isError || !profile ? (
        <EmptyState
          title="No se pudo cargar tu información"
          description="Ocurrió un error al obtener tu membresía y datos. Intenta de nuevo más tarde."
        />
      ) : (
        <>
          {/* ── Membership card ─────────────────────────────────────── */}
          <Card>
            <CardHeader>
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-medium">
                  <Crown className="h-3.5 w-3.5" />
                  Membresía
                </span>
                <Badge
                  className={cn(
                    'flex items-center gap-1 capitalize',
                    TIER_STYLES[profile.membership.tier],
                  )}
                >
                  <Star className="h-3 w-3" />
                  {profile.membership.tier}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="flex items-center gap-1 text-[var(--muted)]">
                    <Award className="h-3 w-3" />
                    <span className="text-[11px] font-medium">Puntos</span>
                  </div>
                  <p className="text-lg font-semibold text-[var(--primary)]">
                    {profile.membership.pointsBalance.toLocaleString()}
                  </p>
                </div>
                <div>
                  <span className="text-[11px] font-medium text-[var(--muted)]">
                    Total gastado
                  </span>
                  <p className="text-lg font-semibold">
                    {formatCents(profile.membership.totalSpent)}
                  </p>
                </div>
              </div>

              {/* Tier progress */}
              <div>
                <div className="mb-1 flex items-center justify-between text-[11px] text-[var(--muted)]">
                  <span>Progreso de nivel</span>
                  <span>
                    {profile.membership.tierProgress.current.toLocaleString()} /{' '}
                    {profile.membership.tierProgress.needed.toLocaleString()} pts
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-[var(--subtle)]">
                  <div
                    className="h-full rounded-full bg-[var(--primary)] transition-all"
                    style={{
                      width: `${Math.min(profile.membership.tierProgress.pct, 100)}%`,
                    }}
                  />
                </div>
              </div>

              <p className="text-[11px] text-[var(--muted)]">
                Miembro desde {formatDate(profile.membership.joinedAt)}
              </p>
            </CardContent>
          </Card>

          {/* ── Payment methods ─────────────────────────────────────── */}
          <Card>
            <CardHeader>
              <span className="flex items-center gap-1.5 text-xs font-medium">
                <CreditCard className="h-3.5 w-3.5" />
                Métodos de pago
              </span>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border)]">
              {profile.paymentMethods.length === 0 ? (
                <p className="py-3 text-xs text-[var(--muted)]">
                  No hay métodos de pago registrados.
                </p>
              ) : (
                profile.paymentMethods.map((pm) => (
                  <PaymentMethodRow key={pm.id} pm={pm} />
                ))
              )}
            </CardContent>
          </Card>

          {/* ── Addresses ───────────────────────────────────────────── */}
          <Card>
            <CardHeader>
              <span className="flex items-center gap-1.5 text-xs font-medium">
                <MapPin className="h-3.5 w-3.5" />
                Direcciones
              </span>
            </CardHeader>
            <CardContent className="divide-y divide-[var(--border)]">
              {profile.addresses.length === 0 ? (
                <p className="py-3 text-xs text-[var(--muted)]">
                  No hay direcciones registradas.
                </p>
              ) : (
                profile.addresses.map((addr) => (
                  <AddressRow key={addr.id} addr={addr} />
                ))
              )}
            </CardContent>
          </Card>
        </>
      )}

      {/* ── Logout ──────────────────────────────────────────────────── */}
      <div className="pt-2">
        <Button
          variant="secondary"
          className="w-full text-[var(--danger)] hover:bg-[var(--danger)]/10"
          onClick={handleLogout}
        >
          <LogOut className="h-3.5 w-3.5" />
          Cerrar sesión
        </Button>
      </div>
    </div>
  )
}

function ProfileSkeleton() {
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2">
        <Skeleton className="h-5 w-5 rounded" />
        <Skeleton className="h-5 w-20" />
      </div>
      <Card>
        <CardContent className="flex items-center gap-4 p-4">
          <Skeleton className="h-14 w-14 rounded-full" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-32" />
            <Skeleton className="h-3 w-40" />
            <Skeleton className="h-3 w-28" />
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <Skeleton className="h-4 w-24" />
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
          <Skeleton className="h-2.5 w-full rounded-full" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <Skeleton className="h-4 w-32" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-10 w-full" />
          <Skeleton className="h-10 w-full" />
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <Skeleton className="h-4 w-24" />
        </CardHeader>
        <CardContent className="space-y-3">
          <Skeleton className="h-16 w-full" />
        </CardContent>
      </Card>
      <Skeleton className="h-8 w-full rounded-[var(--radius)]" />
    </div>
  )
}
