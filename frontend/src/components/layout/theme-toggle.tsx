import { Moon, Sun } from 'lucide-react'
import { useSyncExternalStore } from 'react'
import { Button } from '../ui/button'

function subscribe(callback: () => void): () => void {
  window.addEventListener('storage', callback)
  return () => window.removeEventListener('storage', callback)
}

function getSnapshot(): boolean {
  return document.documentElement.classList.contains('light')
}

export function ThemeToggle() {
  const isLight = useSyncExternalStore(subscribe, getSnapshot, () => false)

  const toggleTheme = () => {
    const nextIsLight = !document.documentElement.classList.contains('light')
    document.documentElement.classList.toggle('light', nextIsLight)
    window.localStorage.setItem('theme', nextIsLight ? 'light' : 'dark')
    window.dispatchEvent(new StorageEvent('storage', { key: 'theme' }))
  }

  return (
    <Button aria-label="Toggle theme" onClick={toggleTheme} size="sm" variant="ghost">
      {isLight ? <Moon className="h-4 w-4" /> : <Sun className="h-4 w-4" />}
    </Button>
  )
}
