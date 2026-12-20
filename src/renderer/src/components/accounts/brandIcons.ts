/**
 * 各来源的官方图标（v2.10.196）
 *
 * 图标口径（都是各家的官方标识，不是自己画的字母）：
 *  - 飞牛 / Apple Music / 网易云 / 酷狗 / QQ音乐 / 波点 / 汽水 / Spotify / YT Music / Emby / Audio Station(DS audio)
 *      → 各自 App Store 官方应用图标（512×512 源，落到 128×128 跟着界面走）
 *  - Navidrome → 项目仓库里的官方 logo（resources/logo-192x192.png）
 *  - Subsonic  → 官网的潜艇 logo（512×406，裁成方形）
 *  - Jellyfin  → 官方 brand 三角标（矢量，按品牌色 #00A4DC 上色）
 * 全部走本地资源，运行时不联网，换机器也不掉图标。
 */
import fnosIcon from '../../assets/brands/fnos.png'
import appleIcon from '../../assets/brands/apple.png'
import neteaseIcon from '../../assets/brands/netease.png'
import kugouIcon from '../../assets/brands/kugou.png'
import qqIcon from '../../assets/brands/qq.png'
import bodianIcon from '../../assets/brands/bodian.png'
import ytmusicIcon from '../../assets/brands/ytmusic.png'
import spotifyIcon from '../../assets/brands/spotify.png'
import qishuiIcon from '../../assets/brands/qishui.png'
import navidromeIcon from '../../assets/brands/navidrome.png'
import subsonicIcon from '../../assets/brands/subsonic.png'
import audiostationIcon from '../../assets/brands/audiostation.png'
import embyIcon from '../../assets/brands/emby.png'
import jellyfinIcon from '../../assets/brands/jellyfin.svg'

export const BRAND_ICON: Record<string, string> = {
  fnos: fnosIcon,
  apple: appleIcon,
  netease: neteaseIcon,
  kugou: kugouIcon,
  qq: qqIcon,
  bodian: bodianIcon,
  ytmusic: ytmusicIcon,
  spotify: spotifyIcon,
  qishui: qishuiIcon,
  navidrome: navidromeIcon,
  subsonic: subsonicIcon,
  audiostation: audiostationIcon,
  emby: embyIcon,
  jellyfin: jellyfinIcon
}

/** 取不到图标时退回品牌色 + 首字（不会出现空白块） */
export const brandIconOf = (id: string): string | undefined => BRAND_ICON[id]
