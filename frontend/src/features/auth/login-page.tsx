import { Link, useNavigate, useSearch } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EigenCoreMark } from '../../components/brand/eigencore-mark'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { ApiError } from '../../lib/api-client'
import { getDefaultWorkspaceTarget, persistLastWorkspace } from './auth-workspace'
import { useAuth } from './use-auth'
import { useLogin } from './auth.api'

type LoginSearch = {
  returnTo?: string
}

export function LoginPage() {
  const navigate = useNavigate()
  const search = useSearch({ strict: false }) as LoginSearch
  const { isAuthenticated, me } = useAuth()
  const login = useLogin()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')

  useEffect(() => {
    if (!isAuthenticated || !me) return
    void navigateToSignedInTarget(navigate, me, search.returnTo)
  }, [isAuthenticated, me, navigate, search.returnTo])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    try {
      await login.mutateAsync({ email, password })
      toast.success('Signed in')
    } catch (error) {
      if (error instanceof ApiError && error.status === 429) {
        toast.error('Too many attempts. Try again shortly.')
        return
      }
      toast.error(error instanceof Error ? error.message : 'Could not sign in')
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--background)] px-4 py-10 text-[var(--foreground)]">
      <Card className="w-full max-w-md pixel-surface">
        <CardContent className="space-y-6 p-6">
          <div className="space-y-4">
            <EigenCoreMark showWordmark />
            <div>
              <h1 className="text-2xl font-semibold tracking-[-0.04em]">Sign in</h1>
              <p className="mt-2 text-sm text-[var(--muted)]">Use your platform account to continue.</p>
            </div>
          </div>
          <form className="space-y-4" onSubmit={handleSubmit}>
            <label className="block"><span className="mb-2 block text-sm font-medium">Email</span><Input autoComplete="email" required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label className="block"><span className="mb-2 block text-sm font-medium">Password</span><Input autoComplete="current-password" required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <Button className="w-full" disabled={login.isPending} type="submit" variant="primary">{login.isPending ? 'Signing in...' : 'Sign in'}</Button>
          </form>
          <p className="text-sm text-[var(--muted)]">Bootstrapping a new install? <Link className="text-[var(--accent)] hover:underline" to="/register">Create the first account</Link>.</p>
        </CardContent>
      </Card>
    </main>
  )
}

async function navigateToSignedInTarget(navigate: ReturnType<typeof useNavigate>, me: NonNullable<ReturnType<typeof useAuth>['me']>, returnTo?: string) {
  if (returnTo?.startsWith('/dashboard/')) {
    await navigate({ replace: true, to: returnTo })
    return
  }

  const target = getDefaultWorkspaceTarget(me)
  if (!target) return
  persistLastWorkspace(target.orgSlug, target.workspaceId)
  await navigate({ params: { orgSlug: target.orgSlug, workspaceSlug: target.workspaceId }, replace: true, to: '/dashboard/$orgSlug/$workspaceSlug' })
}
