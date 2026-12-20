import type { FnBridge } from './index'

declare global {
  interface Window {
    fn: FnBridge
  }
}

export {}
