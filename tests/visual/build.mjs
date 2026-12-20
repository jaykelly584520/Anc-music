// 用应用的实际 React 组件、CSS 和 WebGL 引擎渲染离线样张。产物只存放在 .tmp 下。
import { build } from 'vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'

const reference = process.argv.includes('--reference')
const outDir = resolve('.tmp/lyric-screens', reference ? 'reference' : 'build')
const input = resolve('tests/visual', reference ? 'reference.html' : 'index.html')
await build({
  root: resolve('tests/visual'), base: './', configFile: false, plugins: [react()],
  publicDir: false, logLevel: 'error', define: { __APP_VERSION__: JSON.stringify('test') },
  build: { outDir, emptyOutDir: true, minify: false, target: 'esnext', rollupOptions: { input } }
})
