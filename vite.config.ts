/// <reference types="vitest/config" />
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'

const THEME = '#FFFFFF'

// Garmin's FIT licence forbids removing its notices, and the minifier drops the SDK's line comments.
// So every built chunk that holds SDK code gets the notice back, after minifying.
const garminNotice = (() => {
  const header = readFileSync(new URL('./node_modules/@garmin/fitsdk/src/decoder.js', import.meta.url), 'utf8')
  const lines = header.split('\n').map((l) => l.trim()).filter((l) => /^\/\/ (Copyright|Licensed|may not|Transfer)/.test(l))
  return `/*! Garmin FIT JavaScript SDK. ${lines.map((l) => l.slice(3)).join(' ')} */`
})()
const fitNotice = (chunk: { modules: Record<string, unknown> }) =>
  Object.keys(chunk.modules).some((id) => id.includes('@garmin/fitsdk')) ? garminNotice : ''
const shortcutIcon = [{ src: 'pwa-192.png', sizes: '192x192', type: 'image/png' }]

// base './' keeps the build path-agnostic: the repo may be renamed later.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  // Demo or live, as one literal (src/app/mode.ts). A literal lets the bundler drop the other
  // side's code: the live app carries no seed data or role switcher, the demo no live gate.
  const live = Boolean(env['VITE_SUPABASE_URL'] && env['VITE_SUPABASE_PUBLISHABLE_KEY'])
  return {
  base: './',
  define: {
    __LIVE__: JSON.stringify(live),
    // Link previews need a full address for the image. Vercel gives its own; elsewhere it stays relative.
    'import.meta.env.VITE_SITE': JSON.stringify(
      process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}/` : './',
    ),
    // The build id in error reports: the commit on Vercel, empty elsewhere.
    'import.meta.env.VITE_APP_VERSION': JSON.stringify((process.env.VERCEL_GIT_COMMIT_SHA ?? '').slice(0, 12)),
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['favicon.ico', 'favicon.svg', 'favicon-16.png', 'favicon-32.png', 'apple-touch-icon.png'],
      manifest: {
        id: './',
        start_url: './',
        scope: './',
        name: 'Laree',
        short_name: 'Laree',
        description: 'Training planner for runners, with cycling and swimming as cross-training.',
        lang: 'en-MY',
        display: 'standalone',
        theme_color: THEME,
        background_color: THEME,
        icons: [
          { src: 'pwa-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'pwa-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'pwa-monochrome-512.png', sizes: '512x512', type: 'image/png', purpose: 'monochrome' },
        ],
        shortcuts: [
          { name: 'Log a session', url: './#/athlete/today?sheet=log', icons: shortcutIcon },
          { name: 'Today', url: './#/athlete/today', icons: shortcutIcon },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,woff2,png,svg,ico,webmanifest}'],
        navigateFallback: 'index.html',
        importScripts: ['push-sw.js'],
      },
    }),
  ],
  // The manifest lets scripts/check-budget.ts measure what Today loads.
  build: { target: 'es2022', manifest: true, rolldownOptions: { output: { postBanner: fitNotice } } },
  worker: { rolldownOptions: { output: { postBanner: fitNotice } } },
  test: {
    environment: 'happy-dom',
    setupFiles: ['./src/test/setup.ts'],
    // Above the 25 s async wait in the setup file, so a slow query fails with its own message.
    testTimeout: 60_000,
    // Page tests load whole lazy routes. With a worker per core they starve each other and time out.
    maxWorkers: '50%',
    include: ['src/**/*.test.{ts,tsx}', 'brand/**/*.test.ts', 'scripts/**/*.test.ts', 'supabase/functions/**/*.test.ts'],
    alias: {
      'virtual:pwa-register/react': fileURLToPath(new URL('./src/app/pwa/registerStub.ts', import.meta.url)),
    },
  },
  }
})
