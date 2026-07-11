import { Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useState, type FormEvent } from 'react'
import { toast } from 'sonner'
import { EigenCoreMark } from '../../components/brand/eigencore-mark'
import { Button } from '../../components/ui/button'
import { Card, CardContent } from '../../components/ui/card'
import { Input } from '../../components/ui/input'
import { ApiError } from '../../lib/api-client'
import { getDefaultWorkspaceTarget, persistLastWorkspace } from './auth-workspace'
import { useAuth } from './use-auth'
import { useRegister } from './auth.api'

export function RegisterPage() {
  const navigate = useNavigate()
  const { isAuthenticated, me } = useAuth()
  const register = useRegister()
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [organizationName, setOrganizationName] = useState('')
  const [password, setPassword] = useState('')

  useEffect(() => {
    if (!isAuthenticated || !me) return
    const target = getDefaultWorkspaceTarget(me)
    if (!target) return
    persistLastWorkspace(target.orgSlug, target.workspaceId)
    void navigate({ params: { orgSlug: target.orgSlug, workspaceSlug: target.workspaceId }, replace: true, to: '/dashboard/$orgSlug/$workspaceSlug' })
  }, [isAuthenticated, me, navigate])

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    try {
      await register.mutateAsync({ email, name, organizationName, password })
      toast.success('Account created')
    } catch (error) {
      if (error instanceof ApiError && error.status === 403) {
        toast.error('Registration is closed. Ask an admin for an invitation.')
        return
      }
      toast.error(error instanceof Error ? error.message : 'Could not create account')
    }
  }

  return (
    <main className="grid min-h-screen place-items-center bg-[var(--background)] px-4 py-10 text-[var(--foreground)]">
      <Card className="w-full max-w-md pixel-surface">
        <CardContent className="space-y-6 p-6">
          <div className="space-y-4">
            <EigenCoreMark showWordmark />
            <div>
              <h1 className="text-2xl font-semibold tracking-[-0.04em]">Bootstrap account</h1>
              <p className="mt-2 text-sm text-[var(--muted)]">Registration works for the first owner, or when open signup is enabled.</p>
            </div>
          </div>
          <form className="space-y-4" onSubmit={handleSubmit}>
            <label className="block"><span className="mb-2 block text-sm font-medium">Name</span><Input autoComplete="name" required value={name} onChange={(event) => setName(event.target.value)} /></label>
            <label className="block"><span className="mb-2 block text-sm font-medium">Email</span><Input autoComplete="email" required type="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
            <label className="block"><span className="mb-2 block text-sm font-medium">Organization name</span><Input value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} /></label>
            <label className="block"><span className="mb-2 block text-sm font-medium">Password</span><Input autoComplete="new-password" minLength={10} required type="password" value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            <Button className="w-full" disabled={register.isPending} type="submit" variant="primary">{register.isPending ? 'Creating...' : 'Create account'}</Button>
          </form>
          <p className="text-sm text-[var(--muted)]">Already have an account? <Link className="text-[var(--accent)] hover:underline" to="/login">Sign in</Link>.</p>
        </CardContent>
      </Card>
    </main>
  )
}
