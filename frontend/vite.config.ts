import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import path from "path"
import { defineConfig } from "vite"
import { VitePWA } from "vite-plugin-pwa"
import proxyConfig from "./proxy.config"

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      strategies: 'injectManifest',
      srcDir: 'src',
      filename: 'sw.js',
      registerType: 'autoUpdate',
      includeAssets: ['favicon.ico', 'apple-touch-icon.png', 'mask-icon.svg'],
      manifest: {
        name: 'NiteChat',
        short_name: 'NiteChat',
        description: 'A lightweight NATS-based chat application',
        theme_color: '#ffffff',
        icons: [
          {
            src: 'vite.svg',
            sizes: '192x192',
            type: 'image/svg+xml'
          },
          {
            src: 'vite.svg',
            sizes: '512x512',
            type: 'image/svg+xml'
          }
        ]
      }
    })
  ],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  server: {
    proxy: proxyConfig,
  },
  build: {
    // Increase chunk size warning limit to avoid unnecessary warnings
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      output: {
        // Manual chunk splitting to optimize bundle size
        manualChunks: {
          // Vendor chunks
          vendor: ['react', 'react-dom', 'react-router-dom'],

          // UI library chunks
          ui: [
            '@radix-ui/react-dialog',
            '@radix-ui/react-label',
            '@radix-ui/react-slot',
            '@radix-ui/react-tabs',
            '@radix-ui/react-switch',
            '@radix-ui/react-separator',
            '@ant-design/x'
          ],

          // Utility chunks
          utils: ['clsx', 'tailwind-merge', 'class-variance-authority'],

          // NATS and pocketbase
          network: ['nats.ws', 'pocketbase'],

          // Cryptography
          crypto: ['@noble/ed25519'],

          // Form handling
          forms: ['react-hook-form', '@hookform/resolvers', 'zod'],

          // Development tools
          dev: ['swagger-ui-react']
        }
      }
    }
  },
  // Optimize dependencies
  optimizeDeps: {
    include: [
      'react',
      'react-dom',
      'react-router-dom',
      '@radix-ui/react-dialog',
      '@radix-ui/react-label',
      '@radix-ui/react-slot',
      '@radix-ui/react-tabs',
      '@radix-ui/react-switch',
      '@radix-ui/react-separator',
      '@ant-design/x',
      'lucide-react'
    ]
  }
})