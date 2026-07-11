import { QueryClientProvider } from '@tanstack/react-query'
import { RouterProvider } from '@tanstack/react-router'
import { useEffect } from 'react'
import { Toaster } from 'sonner'
import { queryClient } from './query-client'
import { router } from './router'
import { AuthProvider } from '../features/auth/auth-context'

export function AppProviders() {
  useEffect(() => {
    const storedTheme = window.localStorage.getItem('theme')
    const prefersLight = window.matchMedia('(prefers-color-scheme: light)').matches
    const shouldUseLight = storedTheme === 'light' || (!storedTheme && prefersLight)
    document.documentElement.classList.toggle('light', shouldUseLight)
  }, [])

  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <RouterProvider router={router} />
      </AuthProvider>
      <Toaster richColors position="bottom-right" />
    </QueryClientProvider>
  )
}
