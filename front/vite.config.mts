import { defineConfig } from 'vite'

const target = process.env.BOARDGAME_API_ORIGIN ?? 'http://127.0.0.1:8080'
const proxy = { '/api/v1': { target } }

export default defineConfig(({ mode }) => ({
  base: mode === 'demo' ? '/preview/' : mode === 'hosted' ? '/app/' : '/',
  server: { proxy },
  preview: { proxy },
}))
