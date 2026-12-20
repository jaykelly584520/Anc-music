import { kugouCloudRequest } from './kugou'
import { kugouTrack, type FavoriteResult, type LibTrack } from './library'

type Row = Record<string,unknown>
type FileRow = { hash: string; fileId: number; track: LibTrack | null }
const dict = (item: unknown): Row => item && typeof item === 'object' ? item as Row : {}
const validHash = /^[a-fA-F0-9]{32}$/
const limit = 200

/** 酷狗的歌曲哈希、歌单编号和歌单内的行编号是三种不同的值。 */
export function kugouFavoritesClient(cookie: string, current: () => boolean, send = kugouCloudRequest) {
  async function ask(method: Parameters<typeof send>[1], params: Row) {
    const guard = () => { if (!current()) throw new Error('酷狗账号已切换，请刷新') }
    guard()
    const data = await send(cookie,method,params)
    guard()
    return dict(data)
  }
  async function ownList() {
    for (let page=1; page<=100; page++) {
      const data = await ask('lists',{type:2,total_ver:979,page,pagesize:100})
      if (!Array.isArray(data.info)) break
      const match = data.info.map(dict).find(row => Number(row.listid ?? row.list_id) === 2 &&
        Number(row.type ?? 0) === 0 && Number(row.source ?? 1) === 1)
      if (match) return 2
      if (!data.info.length || data.info.length < 100 || page*100 >= Number(data.total)) break
    }
    throw new Error('酷狗没有返回账号的「我喜欢」歌单，请检查扫码登录')
  }
  async function read(listid: number, offset: number) {
    if (offset % limit !== 0 || offset < 0) throw new Error('酷狗收藏页码有误，请刷新')
    const data = await ask('songs',{listid,type:0,page:offset/limit+1,pagesize:limit,area_code:1,allplatform:1,show_cover:1})
    const raw = data.songs ?? data.info ?? data.list ?? data.files
    if (!Array.isArray(raw)) throw new Error('酷狗未返回有效的收藏列表')
    const rows: FileRow[] = raw.map(item => {
      const row = dict(item)
      const info = {...row,...dict(row.audio_info)}
      const hash = String(info.hash || info.filehash || info.FileHash || '').toUpperCase()
      const fileId = Number(row.fileid ?? row.file_id ?? row.FileID)
      const track = validHash.test(hash) ? kugouTrack({...info,hash,
        filename: info.filename || info.file_name || info.name || info.FileName || info.songname,
        singername: info.singername || info.author_name || info.singer,
        duration: info.duration || Number(info.timelen)/1000 || 0}) : null
      return {hash,fileId,track}
    })
    const total = Number(data.total ?? data.count ?? data.total_count ?? offset+rows.length)
    const end = offset+rows.length
    if (!Number.isSafeInteger(total) || total < 0 || end < total && rows.length !== limit ||
        rows.some(row => !validHash.test(row.hash))) throw new Error('酷狗收藏不完整，请重新读取')
    const next = end < total || (data.total == null && data.count == null && data.total_count == null && rows.length === limit)
      ? end : undefined
    return {rows,total,next}
  }
  async function list(offset: number): Promise<FavoriteResult> {
    const {rows,total,next} = await read(await ownList(),offset)
    const tracks = rows.map(row => row.track).filter((t):t is LibTrack => !!t)
    return {tracks,total,next,note:tracks.length !== rows.length ? '部分酷狗收藏暂时没有返回歌曲详情。' : undefined}
  }
  async function find(listid: number, hash: string) {
    const seen = new Set<string>()
    let offset = 0
    while (offset < 100000) {
      const page = await read(listid,offset)
      const matches = page.rows.filter(row => row.hash === hash)
      if (matches.length > 1) throw new Error('酷狗喜欢歌单中有重复项，请先在平台上核对')
      if (matches.length) return matches[0]
      if (page.next === undefined) return undefined
      const first = page.rows[0].hash
      if (seen.has(first)) break
      seen.add(first)
      offset = page.next
    }
    throw new Error('酷狗没有返回完整的收藏列表，未执行修改')
  }
  async function set(id: string, liked: boolean, metadata?: {title?:string;albumId?:string}) {
    if (!validHash.test(id) || typeof liked !== 'boolean') throw new Error('酷狗歌曲编号无效')
    const hash = id.toUpperCase()
    const listid = await ownList()
    const entry = await find(listid,hash)
    if (!!entry === liked) return
    if (liked) {
      const album = Number(metadata?.albumId)
      const name = typeof metadata?.title === 'string' ? metadata.title.trim().slice(0,300) : ''
      await ask('add',{listid,list_ver:0,type:0,slow_upload:1,scene:'false;null',
        data:[{hash,name,album_id:Number.isSafeInteger(album) && album > 0 ? album : 0,
          number:1,size:0,sort:0,timelen:0,bitrate:0,mixsongid:0}]})
    } else {
      if (!entry || !Number.isSafeInteger(entry.fileId) || entry.fileId < 1) throw new Error('无法核对酷狗收藏的歌曲行号')
      await ask('remove',{listid,list_ver:0,type:0,data:[{fileid:entry.fileId}]})
    }
    if (!!(await find(listid,hash)) !== liked) throw new Error('酷狗尚未确认更改，请刷新核对')
  }
  return {list,set}
}
