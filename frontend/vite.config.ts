/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  envDir: mode === 'test' ? './src/test' : undefined,
  test: {
    environment: 'jsdom',
    globals: false,
    include: ['src/**/*.test.{ts,tsx}'],
    coverage: {
      provider: 'v8',
      reporter: ['text', 'text-summary', 'lcov'],
      thresholds: {
        lines: 80,
        branches: 70,
        functions: 80,
        statements: 80,
      },
      exclude: [
        'src/main.tsx',
        'src/app/**',
        'src/types/**',
        'src/widget/**',
        'src/components/layout/**',
        'src/components/ui/**',
        '**/*.d.ts',
        // Pages are thin composites of hooks + UI components; exercised via e2e.
        'src/features/**/*-page.tsx',
        // API modules are fetch wrappers validated by the mock-server contract.
        'src/features/**/*.api.ts',
      ],
    },
  },
}))
