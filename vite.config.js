import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// GitHub Pages project site at /460final/, built into docs/ so Pages serves it
// from main without a second branch.
export default defineConfig({
  base: '/460final/',
  plugins: [react()],
  build: { outDir: 'docs', emptyOutDir: true },
  // Two CPU-bound material tests exceed vitest's 5 s default on a slow machine.
  test: { testTimeout: 120000 },
})
