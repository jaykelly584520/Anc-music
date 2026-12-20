import type { SVGProps } from 'react'

type P = SVGProps<SVGSVGElement> & { size?: number }

const base = (size: number): SVGProps<SVGSVGElement> => ({
  width: size,
  height: size,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.9,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const
})

export const IconHome = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M3 10.6 12 3l9 7.6" />
    <path d="M5.5 9.6V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.6" />
  </svg>
)

/** 曲库体检：心电图 + 一条基线，比听诊器好画也好认 */
export const IconHealth = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M3 12h3l2-5 3 10 2.4-6 1.6 3H21" />
  </svg>
)

export const IconNote = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M9 18V6l11-2v12" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="17" cy="16" r="3" />
  </svg>
)

export const IconMusic = ({ size = 18, ...rest }: P) => (  <svg {...base(size)} {...rest}>
    <path d="M9 18V5l12-2v13" />
    <circle cx="6" cy="18" r="3" />
    <circle cx="18" cy="16" r="3" />
  </svg>
)

export const IconAlbum = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="2.5" />
  </svg>
)

export const IconArtist = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M20 21v-1.8A4.2 4.2 0 0 0 15.8 15H8.2A4.2 4.2 0 0 0 4 19.2V21" />
    <circle cx="12" cy="7.5" r="4" />
  </svg>
)

export const IconPlaylist = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M3 6h11M3 12h11M3 18h7" />
    <path d="M18 9v8.5" />
    <circle cx="16" cy="18" r="2.2" />
  </svg>
)

export const IconHeart = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M20.6 5.4a5.4 5.4 0 0 0-7.7 0L12 6.3l-.9-.9a5.4 5.4 0 1 0-7.7 7.7l8.6 8.5 8.6-8.5a5.4 5.4 0 0 0 0-7.7Z" />
  </svg>
)

export const IconSearch = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <circle cx="11" cy="11" r="7" />
    <path d="m16.5 16.5 4 4" />
  </svg>
)

export const IconSettings = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h9M17 18h3" />
    <circle cx="15" cy="6" r="2" />
    <circle cx="9" cy="12" r="2" />
    <circle cx="15" cy="18" r="2" />
  </svg>
)

export const IconPlay = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} fill="currentColor" stroke="none" {...rest}>
    <path d="M7.5 4.6a1 1 0 0 1 1.5-.87l10.2 6.4a1.6 1.6 0 0 1 0 2.74L9 19.27a1 1 0 0 1-1.5-.87Z" />
  </svg>
)

export const IconPause = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} fill="currentColor" stroke="none" {...rest}>
    <rect x="6" y="4" width="4.2" height="16" rx="1.4" />
    <rect x="13.8" y="4" width="4.2" height="16" rx="1.4" />
  </svg>
)

export const IconNext = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} fill="currentColor" stroke="none" {...rest}>
    <path d="M5.6 5.3a1 1 0 0 1 1.5-.86l9 6.1a1.6 1.6 0 0 1 0 2.7l-9 6.1a1 1 0 0 1-1.5-.86Z" />
    <rect x="16.6" y="4.4" width="2.6" height="15.2" rx="1.3" />
  </svg>
)

export const IconPrev = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} fill="currentColor" stroke="none" {...rest}>
    <path d="M18.4 5.3a1 1 0 0 0-1.5-.86l-9 6.1a1.6 1.6 0 0 0 0 2.7l9 6.1a1 1 0 0 0 1.5-.86Z" />
    <rect x="4.8" y="4.4" width="2.6" height="15.2" rx="1.3" />
  </svg>
)

export const IconOrder = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M3.5 5.5H20M3.5 12H14M3.5 18.5H20.5M17 15l3.5 3.5L17 22" />
  </svg>
)

export const IconShuffle = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M17 4h4v4" />
    <path d="M3 20 21 4" />
    <path d="M21 16v4h-4" />
    <path d="m15 15 6 5" />
    <path d="m3 4 5 4.2" />
  </svg>
)

export const IconRepeat = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M17 2.5 20.5 6 17 9.5" />
    <path d="M3.5 12V9.8A3.8 3.8 0 0 1 7.3 6h13.2" />
    <path d="M7 21.5 3.5 18 7 14.5" />
    <path d="M20.5 12v2.2a3.8 3.8 0 0 1-3.8 3.8H3.5" />
  </svg>
)

export const IconRepeatOne = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M17 2.5 20.5 6 17 9.5" />
    <path d="M3.5 12V9.8A3.8 3.8 0 0 1 7.3 6h13.2" />
    <path d="M7 21.5 3.5 18 7 14.5" />
    <path d="M20.5 12v2.2a3.8 3.8 0 0 1-3.8 3.8H3.5" />
    <path d="M11 10.6 12.4 10v4.4" strokeWidth="1.7" />
  </svg>
)

export const IconVolume = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M11 4.5 6.5 8.2H3v7.6h3.5L11 19.5z" />
    <path d="M15.2 8.6a4.8 4.8 0 0 1 0 6.8" />
    <path d="M18 6a8.4 8.4 0 0 1 0 12" />
  </svg>
)

export const IconVolumeMute = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M11 4.5 6.5 8.2H3v7.6h3.5L11 19.5z" />
    <path d="m15.5 9.5 5 5M20.5 9.5l-5 5" />
  </svg>
)

export const IconQueue = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M3 6h13M3 12h13M3 18h8" />
    <path d="M20 9v9" />
    <circle cx="18" cy="18.5" r="2" />
  </svg>
)

export const IconLyrics = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <rect x="3" y="4.5" width="18" height="15" rx="3" />
    <path d="M7 10h4M7 14h7M14.5 10h2.5" />
  </svg>
)

export const IconBack = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M14.5 5 7.5 12l7 7" />
  </svg>
)

export const IconForward = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M9.5 5 16.5 12l-7 7" />
  </svg>
)

export const IconClose = ({ size = 16, ...rest }: P) => (
  <svg {...base(size)} strokeWidth={1.7} {...rest}>
    <path d="M5 5l14 14M19 5 5 19" />
  </svg>
)

export const IconMinimize = ({ size = 16, ...rest }: P) => (
  <svg {...base(size)} strokeWidth={1.5} {...rest}>
    <path d="M5 12h14" />
  </svg>
)

export const IconMaximize = ({ size = 16, ...rest }: P) => (
  <svg {...base(size)} strokeWidth={1.5} {...rest}>
    <rect x="5.5" y="5.5" width="13" height="13" rx="1.5" />
  </svg>
)

export const IconRestore = ({ size = 16, ...rest }: P) => (
  <svg {...base(size)} strokeWidth={1.5} {...rest}>
    <rect x="4.5" y="7.5" width="11" height="11" rx="1.5" />
    <path d="M8 7.5V5.5h10.5V16" />
  </svg>
)

export const IconPlus = ({ size = 16, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M12 5v14M5 12h14" />
  </svg>
)

export const IconDisc = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="1.6" fill="currentColor" stroke="none" />
  </svg>
)

export const IconClock = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3.2 2" />
  </svg>
)

export const IconSparkle = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M12 3.5 13.8 9.2 19.5 11 13.8 12.8 12 18.5 10.2 12.8 4.5 11 10.2 9.2Z" />
    <path d="M18.5 16.5 19.2 18.8 21.5 19.5 19.2 20.2 18.5 22.5 17.8 20.2 15.5 19.5 17.8 18.8Z" strokeWidth="1.5" />
  </svg>
)

export const IconVinyl = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <circle cx="12" cy="12" r="9" />
    <circle cx="12" cy="12" r="3.2" />
    <circle cx="12" cy="12" r="0.9" fill="currentColor" stroke="none" />
  </svg>
)

export const IconExpand = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
  </svg>
)

export const IconMore = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <circle cx="12" cy="5.5" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
    <circle cx="12" cy="18.5" r="1.4" fill="currentColor" stroke="none" />
  </svg>
)

export const IconFolder = ({ size = 18, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M3.5 6.5a2 2 0 0 1 2-2h4l2 2.5h7a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2Z" />
  </svg>
)

export const IconSort = ({ size = 16, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M7 4v13M7 20l-3-3.2M7 20l3-3.2M17 20V7M17 4l-3 3.2M17 4l3 3.2" />
  </svg>
)

export const IconRefresh = ({ size = 16, ...rest }: P) => (
  <svg {...base(size)} {...rest}>
    <path d="M20.4 12a8.4 8.4 0 1 1-2.6-6.05" />
    <path d="M20.6 4.4v5.1h-5.1" />
  </svg>
)
