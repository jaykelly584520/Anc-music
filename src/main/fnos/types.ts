/** 飞牛音乐接口返回的数据模型（字段按实测宽松定义，缺失字段留空即可） */

export interface FnArtist {
  guid: string
  name: string
  coverId?: string
  coverGuid?: string
  albumCount?: number
  trackCount?: number
  [key: string]: unknown
}

export interface FnAlbum {
  guid: string
  name: string
  coverId?: string
  coverGuid?: string
  artists?: FnArtist[]
  artistName?: string
  trackCount?: number
  year?: number
  releaseDate?: string
  [key: string]: unknown
}

export interface FnAudioSpec {
  duration?: number
  format?: string
  bitRate?: number
  sampleRate?: number
  bitDepth?: number
  channels?: number
  [key: string]: unknown
}

export interface FnTrack {
  guid: string
  title: string
  artists?: FnArtist[]
  album?: FnAlbum
  audioSpec?: FnAudioSpec
  coverId?: string
  coverGuid?: string
  trackNo?: number
  discNo?: number
  isFavorite?: boolean
  size?: number
  [key: string]: unknown
}

export interface FnPlaylist {
  guid: string
  name: string
  coverId?: string
  coverGuid?: string
  trackCount?: number
  description?: string
  [key: string]: unknown
}

export interface FnPaged<T> {
  list: T[]
  total: number
}

export interface FnUser {
  guid?: string
  username?: string
  nickname?: string
  avatar?: string
  [key: string]: unknown
}
