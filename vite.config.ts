import { fileURLToPath, URL } from 'node:url'
import { defineConfig, type Plugin, type ViteDevServer } from 'vite'
import react from '@vitejs/plugin-react'

// Serve the standalone HTML entry at a clean URL in dev and preview.
function posDemoEntry(): Plugin {
  const rewrite = (server: Pick<ViteDevServer, 'middlewares'>) => {
    server.middlewares.use((request, _response, next) => {
      const [pathname, query] = (request.url ?? '').split('?')
      if (pathname === '/pos' || pathname === '/pos/') {
        request.url = `/posfedemo.html${query === undefined ? '' : `?${query}`}`
      }
      next()
    })
  }
  return {
    name: 'pos-demo-entry',
    configureServer: rewrite,
    configurePreviewServer: rewrite,
  }
}

export default defineConfig({
  plugins: [react(), posDemoEntry()],
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  build: {
    rollupOptions: {
      input: {
        main: fileURLToPath(new URL('./index.html', import.meta.url)),
        posfedemo: fileURLToPath(new URL('./posfedemo.html', import.meta.url)),
      },
    },
  },
  server: {
  port: 5175,
  strictPort: true,
  proxy: {
    '/api/pos-runtime': {
      target: 'http://localhost:8080', changeOrigin: true, ws: true,
    },
    '/api/pos-entry': {
      target: 'http://localhost:8080',
      changeOrigin: true,
    },
    '/api/item-library': {
      target: 'http://localhost:8080', changeOrigin: true,
    },
    '/api/pos-catalogs': {
      target: 'http://localhost:8080',
      changeOrigin: true,
    },
    '/api/companies': {
      target: 'http://localhost:8080',
      changeOrigin: true,
      ws: true,
    },
    '/api/groups': {
      target: 'http://localhost:8080',
      changeOrigin: true,
      ws: true,
    },
  },
},
})
