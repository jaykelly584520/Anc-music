import type { ImmStyleKey } from '../store'

/**
 * 每档歌词样式的缩略色板：各档自己的配色 + 代表图形，画成一张小卡。
 * 不是截图，是程序化配比 —— 零成本、零加载，切档前一眼能认出是哪一档。
 *
 * 名字照 Folia 的 17 格（商籁 凝彩 绘光 花火 町景 雾笺 流光 / 心象 云阶 浮名
 * 倾诉 回环 莫奈 时计 / 群唱 镜台 静止），外加 Anc 自己的「无尽磁贴」。
 */
export const STYLE_SWATCH: Record<ImmStyleKey, string> = {
  tune: 'radial-gradient(circle at 69% 35%,#ffdc94 0 8%,transparent 8.2%),linear-gradient(176deg,#11152f,#5a5076 51%,#f3ac86 68%,#382e59 68.2%,#141732 78%)',
  metaphor: 'radial-gradient(circle at 45% 38%,#171616 0 21%,transparent 21.5%),radial-gradient(circle at 62% 64%,#171616 0 14%,transparent 14.5%),radial-gradient(#211b18 .75px,transparent .8px) 0 0/4px 4px,#e4ded2',
  /* 商籁：书页 —— 纸底 + 竖排密纹 */
  sonnet:
    'repeating-linear-gradient(90deg, rgba(30,26,20,.18) 0 1px, transparent 1px 7px), linear-gradient(180deg, #efe9dc 0%, #d9cfbc 100%)',
  /* 凝彩：印刷网点与深蓝色块 */
  tempera:
    'radial-gradient(ellipse 45% 110% at 49% 42%, #18293c 40%, #162439 72%, transparent 72.4%), radial-gradient(#22364d5c .8px, transparent 1px) 0 0 / 4px 4px, linear-gradient(136deg, #8da5b0, #c3c7d1 52%, #6d90a2)',
  /* 绘光：一道青绿光带斜切过深底 */
  lumiere:
    'linear-gradient(104deg, transparent 24%, rgba(168,228,255,.62) 40%, rgba(120,255,214,.36) 53%, transparent 72%), linear-gradient(178deg, #050e16 0%, #102d38 58%, #04090d 100%)',
  /* 花火：两块斜切色 + 暖底 */
  hanabi:
    'linear-gradient(126deg, #ff4d6d 0 36%, transparent 36%), linear-gradient(214deg, #ffd166 0 28%, transparent 28%), #120c1c',
  /* 町景：夜里一条街，密集窗格 */
  machi:
    'radial-gradient(70% 60% at 50% 78%, rgba(255,172,96,.32), transparent 70%), repeating-linear-gradient(90deg, rgba(255,214,140,.2) 0 1px, transparent 1px 34px), linear-gradient(180deg, #0d1626 0%, #16223a 62%, #070c15 100%)',
  /* 雾笺：雾面竖纹 */
  nebbia:
    'repeating-linear-gradient(158deg, rgba(255,255,255,.17) 0 1px, transparent 1px 6px), linear-gradient(180deg, #14343f 0%, #0a1a22 100%)',
  /* 流光：中心一点，往外一圈圈化开 */
  cadenza:
    'radial-gradient(circle at 50% 44%, rgba(255,255,255,.5) 0 1.5px, rgba(255,255,255,.08) 1.5px 5px, transparent 5px), radial-gradient(circle at 50% 44%, #3d5a86 0, #131a28 58%, #07090f 100%)',
  /* 心象：深蓝紫雾团 */
  diorama:
    'radial-gradient(58% 58% at 40% 54%, #7a3bd0 0, transparent 62%), radial-gradient(52% 52% at 68% 40%, #1f6f9c 0, transparent 66%), #0a0713',
  /* 云阶：一层层往上收的台阶光 */
  cappella:
    'repeating-linear-gradient(180deg, rgba(216,232,255,.34) 0 2px, transparent 2px 26px), radial-gradient(70% 70% at 50% 100%, rgba(120,170,255,.5) 0, transparent 64%), #070a12',
  /* 浮名：一缕青烟 */
  fume:
    'radial-gradient(38% 62% at 50% 40%, rgba(196,214,200,.5) 0, transparent 66%), radial-gradient(70% 40% at 40% 74%, rgba(120,150,140,.28) 0, transparent 70%), #0b0f0e',
  /* 倾诉：一列细字的暖棕 */
  partita:
    'repeating-linear-gradient(0deg, rgba(240,222,190,.42) 0 1px, transparent 1px 8px), linear-gradient(180deg, #1a1510 0%, #2b2118 60%, #0d0a07 100%)',
  /* 时计：一道钟摆的弧 */
  pendolo:
    'radial-gradient(70% 70% at 50% 118%, rgba(255,236,196,.34) 0, transparent 62%), repeating-conic-gradient(from 0deg at 50% 118%, rgba(255,255,255,.14) 0 2deg, transparent 2deg 12deg), #0a0806',
  /* 回环：网格环 */
  classic:
    'repeating-linear-gradient(0deg, rgba(160,220,255,.26) 0 1px, transparent 1px 8px), repeating-linear-gradient(90deg, rgba(160,220,255,.26) 0 1px, transparent 1px 8px), #061019',
  /* 莫奈：睡莲的蓝绿紫斑点 */
  monet:
    'radial-gradient(34% 30% at 30% 36%, rgba(120,160,220,.6) 0, transparent 66%), radial-gradient(30% 26% at 68% 44%, rgba(150,196,160,.5) 0, transparent 68%), radial-gradient(36% 32% at 46% 78%, rgba(178,140,196,.44) 0, transparent 66%), #0e1418',
  /* 群唱：几列并排的声波 */
  claddagh:
    'repeating-linear-gradient(90deg, rgba(255,206,150,.34) 0 2px, transparent 2px 9px), linear-gradient(180deg, rgba(255,150,90,.28) 0, transparent 58%), #150d0a',
  /* 镜台：棱镜斜带 */
  tilt:
    'linear-gradient(116deg, transparent 38%, rgba(255,110,180,.74) 46%, rgba(120,214,255,.74) 55%, rgba(255,214,120,.62) 63%, transparent 72%), #0b0a12',
  /* 静止：几乎全黑，只留一点灰 */
  still:
    'radial-gradient(50% 50% at 50% 50%, rgba(190,196,210,.14) 0, transparent 70%), #060607',
  /* 无尽磁贴：一片格子 */
  bravais:
    'repeating-linear-gradient(0deg, rgba(255,255,255,.22) 0 1px, transparent 1px 7px), repeating-linear-gradient(90deg, rgba(255,255,255,.22) 0 1px, transparent 1px 7px), #0a0a10',
  /* 52Hz：中灰底 + 从中心一圈圈散开的年轮（照 mod 的 preview.jpg 取形） */
  rings:
    'radial-gradient(circle at 50% 50%, transparent 0 11%, rgba(255,255,255,.42) 11% 12.4%, transparent 12.4% 23%, rgba(255,255,255,.30) 23% 24.4%, transparent 24.4% 36%, rgba(255,255,255,.20) 36% 37.4%, transparent 37.4% 50%, rgba(255,255,255,.12) 50% 51.2%, transparent 51.2%), radial-gradient(62% 62% at 50% 50%, #7c7f85 0%, #4a4d54 46%, #26282d 100%)',
  /* 虹光：一条黄→绿→青→紫的斜向光带扫过暗底（照 mod 的逐字色相轮转取形） */
  aurora:
    'linear-gradient(108deg, #101018 0%, #1b1b26 28%, #ffcf5c 42%, #7ef29a 50%, #62e2f5 58%, #b07bff 66%, #1b1b26 82%, #101018 100%)'
}

/**
 * 每档的缩略预览图（**真画面**，不是色块）：v2.10.173 起样式墙改用实拍帧。
 * 来源是各档在播放状态下、同一句歌词处截的一帧，统一裁成 16:9 → 480×270 JPEG。
 * 缺图（新加的档还没配图）时回落 STYLE_SWATCH，样式墙不会留白格。
 */
const PREVIEW_URLS = import.meta.glob('../assets/style-preview/*.jpg', {
  eager: true,
  query: '?url',
  import: 'default'
}) as Record<string, string>

export const STYLE_PREVIEW: Partial<Record<ImmStyleKey, string>> = Object.fromEntries(
  Object.entries(PREVIEW_URLS).map(([path, url]) => [
    (path.split('/').pop() ?? '').replace(/\.jpg$/i, ''),
    url
  ])
) as Partial<Record<ImmStyleKey, string>>
