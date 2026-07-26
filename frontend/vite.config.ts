/// <reference types="vitest/config" />
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  // Tests must not inherit the developer's git-ignored .env: with every VITE_*
  // var defined, the `??` fallbacks in api-client.ts never execute, so local
  // runs diverge from CI (which has no .env) on both assertions and branch
  // coverage. Point envDir at a directory with no env files so `import.meta.env`
  // is empty everywhere; tests that need a var declare it with vi.stubEnv.
  envDir: mode === 'test' ? './src/test' : undefined,
  test: {
    environment: 'jsdom',
    globals: false,
    setupFiles: ['./src/test/setup.ts'],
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
        'src/router.tsx',
        'src/lazy-pages.tsx',
        'src/test/**',
        '**/*.d.ts',
        // Legacy API stubs against the retired Go backend (:18080).
        // These are untested placeholders being replaced as features migrate
        // to the agent-service. Remove from exclude as each gains tests.
        'src/features/agents/agents.api.ts',
        'src/features/agents/providers.api.ts',
        'src/features/audit-logs/audit-logs.api.ts',
        'src/features/auth/auth.api.ts',
        'src/features/channels/channels.api.ts',
        'src/features/contacts/contacts.api.ts',
        'src/features/knowledge-bases/knowledge-bases.api.ts',
        'src/features/mcp-servers/mcp-servers.api.ts',
        'src/features/mock-debug/mock.api.ts',
        'src/features/ocr/ocr.api.ts',
        'src/features/organization-settings/organization-settings.api.ts',
        'src/features/prompts/prompts.api.ts',
        'src/features/skills/skills.api.ts',
        'src/features/tools/tools.api.ts',
        'src/features/workspace-settings/workspace-settings.api.ts',
        // ai-chat.api.ts: React Query hooks + sessionStorage store.
        // The SSE protocol translation is tested via ai-chat.schema.test.ts;
        // the hooks are thin wrappers exercised in e2e.
        'src/features/ai-chat/ai-chat.api.ts',
      ],
    },
  },
}))
