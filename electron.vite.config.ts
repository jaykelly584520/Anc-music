import { cpSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'

/**
 * 壁纸引擎的插件包（mod-main.cjs / scene.cjs / vendor WebWallGL）是运行时用
 * createRequire 加载的 CJS，不能被打进 bundle，只能原样躺在 out/main/wepkg。
 * build 每次都清 out，所以构建收尾时重新落一份，免得 require 抛 MODULE_NOT_FOUND 被吞掉。
 */
const copyWallpaperPkg = () => ({
  name: 'copy-wallpaper-wepkg',
  closeBundle() {
    cpSync(resolve(__dirname, 'src/main/wallpaper'), resolve(__dirname, 'out/main/wepkg'), {
      recursive: true
    })
  }
})

/** 版本号在构建时烧进产物，界面显示不再依赖运行时读取，避免「装了新版还显示旧号」 */
const pkg = JSON.parse(readFileSync(resolve(__dirname, 'package.json'), 'utf8')) as { version: string }
const APP_VERSION = JSON.stringify(pkg.version)

export default defineConfig(({ command }) => ({
  main: {
    plugins: [externalizeDepsPlugin(), copyWallpaperPkg()],
    define: {
      __APP_VERSION__: APP_VERSION,
      __ANC_DEV_TOOLS__: JSON.stringify(command === 'serve' || process.env.ANC_DEV_TOOLS === '1')
    },
    build: {
      // scripts/clean-out.mjs 在构建前统一清理三个目标的输出。
      emptyOutDir: false,
      rollupOptions: { input: { index: resolve(__dirname, 'src/main/index.ts') } }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()],
    define: { __APP_VERSION__: APP_VERSION },
    build: {
      emptyOutDir: false,
      rollupOptions: { input: { index: resolve(__dirname, 'src/preload/index.ts') } }
    }
  },
  renderer: {
    root: resolve(__dirname, 'src/renderer'),
    resolve: {
      alias: { '@': resolve(__dirname, 'src/renderer/src') }
    },
    define: { __APP_VERSION__: APP_VERSION },
    plugins: [react()],
    build: {
      emptyOutDir: false,
      rollupOptions: { input: { index: resolve(__dirname, 'src/renderer/index.html') } }
    }
  }
}))
