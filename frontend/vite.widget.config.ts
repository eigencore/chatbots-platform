/// <reference types="vitest/config" />
import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

/**
 * Widget build config — produces a standalone JS bundle for the Cheo chat
 * widget. This is separate from the main app build so the widget can be loaded
 * via <script> on any page.
 *
 * Run: `bun run build:widget`
 * Output: dist-widget/cheo-widget.js
 */
export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    lib: {
      entry: resolve(__dirname, 'src/widget/index.ts'),
      name: 'CheoWidget',
      fileName: () => 'cheo-widget.js',
      formats: ['iife'],
    },
    outDir: 'dist-widget',
    emptyOutDir: true,
    // The widget has no runtime dependencies — everything is bundled inline.
    rollupOptions: {
      external: [],
    },
  },
  // No test config here — tests run via the main vite.config.ts.
})
