import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  // React Flow uses the compiler cache helper. React 19 already ships it.
  resolve: { alias: { 'react-compiler-runtime': 'react/compiler-runtime' } },
  build: { outDir: '../public/dist', emptyOutDir: true },
})
