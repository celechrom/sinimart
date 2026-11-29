import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

// Two separate apps from one codebase:
//   vite build --mode pos         -> dist/pos.html
//   vite build --mode backoffice  -> dist/backoffice.html
export default defineConfig(({ mode }) => ({
  plugins: [react(), viteSingleFile({ removeViteModuleLoader: true })],
  // practice data only in test builds: SINIMART_DEMO=1 (npm run build:demo)
  define: { __SM_DEMO__: JSON.stringify(process.env.SINIMART_DEMO === '1') },
  build: {
    assetsInlineLimit: 100000000,
    emptyOutDir: false,
    rollupOptions: { input: `${mode === 'production' ? 'pos' : mode}.html` },
  },
}))
