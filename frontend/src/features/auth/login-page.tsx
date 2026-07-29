import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, LogIn } from 'lucide-react'
import { useAuth } from './auth-context'
import { bnplFetch } from '../../lib/bnpl-client'
import { UserSchema, type User } from './auth.api'
import { z } from 'zod'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { Skeleton } from '../../components/ui/skeleton'

// ── Test users query ─────────────────────────────────────────────────
const TestUsersResponseSchema = z.object({
  data: z.array(UserSchema),
})

function fetchTestUsers(): Promise<User[]> {
  return bnplFetch<unknown>('/api/v1/users?scenario=true&limit=5').then((raw) =>
    TestUsersResponseSchema.parse(raw).data,
  )
}

// ── Page ─────────────────────────────────────────────────────────────
export function LoginPage() {
  const navigate = useNavigate()
  const { user, login } = useAuth()

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('123456')
  const [submitting, setSubmitting] = useState(false)

  const { data: testUsers, isLoading: testUsersLoading } = useQuery({
    queryKey: ['users', 'test'],
    queryFn: fetchTestUsers,
  })

  // Redirect to home if already logged in
  useEffect(() => {
    if (user) {
      navigate({ to: '/' })
    }
  }, [user, navigate])

  // Widget context
  useEffect(() => {
    window.Cheo?.('setContext', { page: 'login', pageData: { step: 'credentials' } })
  }, [])

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (submitting) return
    setSubmitting(true)
    try {
      await login(email, password)
      await navigate({ to: '/' })
    } catch (err) {
      toast.error('No se pudo iniciar sesión', {
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo',
      })
    } finally {
      setSubmitting(false)
    }
  }

  async function handleQuickLogin(testEmail: string) {
    if (submitting) return
    setSubmitting(true)
    setEmail(testEmail)
    setPassword('123456')
    try {
      await login(testEmail, '123456')
      await navigate({ to: '/' })
    } catch (err) {
      toast.error('No se pudo iniciar sesión', {
        description: err instanceof Error ? err.message : 'Inténtalo de nuevo',
      })
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-[var(--primary-soft)] px-4 py-10">
      <div className="w-full max-w-sm">
        {/* Brand */}
        <div className="mb-6 text-center">
          <h1 className="text-3xl font-bold tracking-tight text-[var(--primary)]">Cashea</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">Compra ahora, paga después</p>
        </div>

        {/* Login card */}
        <Card>
          <CardContent className="p-5">
            <form onSubmit={handleSubmit} className="flex flex-col gap-3">
              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--foreground)]">Email</span>
                <Input
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  placeholder="tu@email.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  disabled={submitting}
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-medium text-[var(--foreground)]">Contraseña</span>
                <Input
                  type="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  disabled={submitting}
                />
                <span className="text-[10px] text-[var(--muted)]">Demo password: 123456</span>
              </label>

              <Button
                type="submit"
                variant="primary"
                size="md"
                className="mt-1 w-full"
                disabled={submitting}
              >
                {submitting ? (
                  <>
                    <Loader2 className="size-3.5 animate-spin" />
                    Iniciando sesión...
                  </>
                ) : (
                  <>
                    <LogIn className="size-3.5" />
                    Iniciar sesión
                  </>
                )}
              </Button>
            </form>
          </CardContent>
        </Card>

        {/* Test users */}
        <div className="mt-6">
          <h2 className="mb-2 px-1 text-xs font-semibold text-[var(--foreground)]">
            Usuarios de prueba
          </h2>
          <Card>
            <CardContent className="flex flex-col gap-2 p-3">
              {testUsersLoading ? (
                <>
                  {Array.from({ length: 3 }).map((_, i) => (
                    <Skeleton key={i} className="h-10 w-full" />
                  ))}
                </>
              ) : testUsers && testUsers.length > 0 ? (
                testUsers.map((u) => (
                  <button
                    key={u.id}
                    type="button"
                    onClick={() => handleQuickLogin(u.email)}
                    disabled={submitting}
                    className="flex w-full items-center justify-between gap-3 rounded-[var(--radius)] border border-[var(--border)] bg-[var(--card)] px-3 py-2 text-left transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--subtle)] disabled:pointer-events-none disabled:opacity-50"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-xs font-medium text-[var(--foreground)]">
                        {u.firstName} {u.lastName}
                      </span>
                      <span className="truncate text-[10px] text-[var(--muted)]">{u.email}</span>
                    </span>
                    <LogIn className="size-3.5 shrink-0 text-[var(--muted)]" />
                  </button>
                ))
              ) : (
                <p className="px-1 py-2 text-xs text-[var(--muted)]">
                  No hay usuarios de prueba disponibles.
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}
