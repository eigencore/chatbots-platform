import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { Toaster } from 'sonner'
import { useEffect } from 'react'
import { queryClient } from './query-client'
import { router } from './router'
import { AuthProvider, useAuth } from '../features/auth/auth-context'
import { loadWidget } from './widget-loader'

function WidgetLoader() {
  const { user } = useAuth()

  useEffect(() => {
    if (user) {
      loadWidget().then(() => {
        window.Cheo?.('setUser', {
          id: user.id,
          name: `${user.firstName} ${user.lastName}`,
          email: user.email,
        })
      }).catch(() => {
        // Widget failed to load — non-blocking, the app still works.
      })
    }
  }, [user])

  return null
}

export function AppProviders() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
        <WidgetLoader />
      </AuthProvider>
      <Toaster richColors position="bottom-right" />
    </QueryClientProvider>
  )
}
