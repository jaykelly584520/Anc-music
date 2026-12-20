/// <reference types="vite/client" />

declare module '*.css'
declare module '*.svg'
declare module '*.png'

/** 构建时注入的版本号（见 electron.vite.config.ts 的 define） */
declare const __APP_VERSION__: string
