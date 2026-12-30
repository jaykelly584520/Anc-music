// Explicit development builds only; the default production build excludes this module.
import type { BrowserWindow } from 'electron'
import { writeFileSync } from 'node:fs'
import { normalizeBase } from '../fnos/client'
import type { ConfigStore } from '../store'
import { debugLog } from '../log'

export function prepareDevLogin(store: Pick<ConfigStore, 'patch'>): void {
  const devLogin = process.env['FN_DEV_LOGIN']
  if (devLogin) {
    const [baseUrl, username, password] = devLogin.split('|')
    if (baseUrl && username && password) {
      store.patch({ baseUrl: normalizeBase(baseUrl), username, password, token: undefined })
    }
  }
}

export function installDevE2e(win: BrowserWindow, quit: () => void): void {
  const devShot = process.env['FN_DEV_SHOT']
  const devPlay = process.env['FN_DEV_PLAY'] === '1'
  const devPage = process.env['FN_DEV_PAGE'] ?? ''
  if (!(devShot || devPlay) || win.isDestroyed()) return
  const w = win
  const done = (): void => {
    void (async () => {
      try {
        if (devPage) {
          // 直达指定侧边栏页面（歌单/歌曲/设置/专辑...），可选再点某个按钮
          const nav = await w.webContents.executeJavaScript(
            `(() => { const el = [...document.querySelectorAll('.nav-item')].find(n => n.textContent.includes(${JSON.stringify(devPage)})); if (el) el.click(); return !!el })()`
          )
          debugLog('[dev-e2e] nav to', devPage, nav)
          if (process.env['FN_DEV_CLICK']) {
            await new Promise((r) => setTimeout(r, 3000))
            const clickRes = await w.webContents.executeJavaScript(
              `(() => { const btn = [...document.querySelectorAll('button')].find(b => b.textContent.includes(${JSON.stringify(process.env['FN_DEV_CLICK'])})); if (btn) btn.click(); return !!btn })()`
            )
            debugLog('[dev-e2e] clicked button:', clickRes)
          }
        }
        if (devPlay) {
          // 先截主页（今日推荐 Hero）
          writeFileSync(devShot || 'ui-shot.png', (await w.webContents.capturePage()).toPNG())
          debugLog('[dev-e2e] home shot saved')
          const clicked = await w.webContents.executeJavaScript(
            `(() => { const r = document.querySelector('.tr-row'); if (r) r.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })); return !!r })()`
          )
          debugLog('[dev-e2e] clicked row:', clicked)
        }
      } catch (e) {
        debugLog('[dev-e2e] click err:', e)
      }
      setTimeout(() => {
        void (async () => {
          try {
            if (devPlay) {
              // 打开全屏播放页
              await w.webContents.executeJavaScript(
                `(() => { const el = document.querySelector('.np-art'); if (el) el.dispatchEvent(new MouseEvent('click', { bubbles: true })); return !!el })()`
              )
              debugLog('[dev-e2e] now playing opened')
            } else if (process.env['FN_DEV_CTX'] === '1') {
              // 右键菜单测试
              await w.webContents.executeJavaScript(
                `(() => { const r = document.querySelector('.tr-row'); if (r) { const b = r.getBoundingClientRect(); r.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: b.left + 120, clientY: b.top + 20 })) } return !!r })()`
              )
              debugLog('[dev-e2e] ctx opened')
              const ctxState = await w.webContents.executeJavaScript(
                `(() => { const m = document.querySelector('.ctx-menu'); return { menu: !!m, text: m ? m.textContent.slice(0, 80) : '' } })()`
              )
              debugLog('[dev-e2e] ctx state:', JSON.stringify(ctxState))
            }
          } catch (e) {
            debugLog('[dev-e2e] open err:', e)
          }
          setTimeout(() => {
            void (async () => {
              try {
                const img = await w.webContents.capturePage()
                writeFileSync(devShot ? devShot.replace('.png', '-np.png') : 'ui-np.png', img.toPNG())
                debugLog('[dev-e2e] nowplaying shot saved')
                const state = await w.webContents.executeJavaScript(
                  `(() => ({ np: !!document.querySelector('.nowplaying'), vinyl: !!document.querySelector('.vinyl-disc'), lyrics: (document.querySelector('.np-lyrics')||{textContent:''}).textContent.slice(0,120), toast: (document.querySelector('.toast')||{textContent:''}).textContent }))()`
                )
                debugLog('[dev-e2e] state:', JSON.stringify(state))
              } catch (e) {
                debugLog('[dev-e2e] shot err:', e)
              }
              quit()
            })()
          }, devPlay ? 5000 : 0)
        })()
      }, devPlay ? 10000 : 3500)
    })()
  }
  w.webContents.once('did-finish-load', () => setTimeout(done, devPlay ? 6000 : 2500))
}
