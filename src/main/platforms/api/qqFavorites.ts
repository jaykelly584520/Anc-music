import { req, UA, type SessionFetch } from './http'
import { qqTrack, type FavoriteResult, type LibTrack } from './library'

type Row = Record<string,unknown>
const obj = (v: unknown): Row => typeof v === 'object' && v !== null ? v as Row : {}
const text = (v: unknown) => typeof v === 'string' ? v.trim() : ''
const favoriteDir = 201 // QQ 音乐系统的「我喜欢」，不能按显示名匹配自建歌单。

/** 只在 QQ 音乐专用分区以网页登录态访问同一官网。凭据由会话管理，不交给渲染层。 */
export function qqFavoritesClient(send: SessionFetch, current: () => boolean = () => true) {
  function guard() {
    if (!current()) throw new Error('QQ 音乐账号已切换，请刷新')
  }
  async function query(module: string, method: string, param: Row): Promise<Row> {
    guard()
    const response = await req('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method:'POST', sessionFetch:send,
      headers:{ 'User-Agent':UA, 'Content-Type':'application/json;charset=utf-8',
        Origin:'https://y.qq.com', Referer:'https://y.qq.com/' },
      body:JSON.stringify({comm:{ct:24,cv:0,format:'json',platform:'yqq.json'},req_0:{module,method,param}})
    })
    guard()
    const root = obj(response.json)
    const result = obj(root.req_0)
    if (response.status !== 200 || root.code !== 0 || result.code !== 0 || !result.data) {
      throw new Error('QQ 音乐未确认请求，请验证账号或在官网操作后刷新')
    }
    return obj(result.data)
  }

  async function profile() {
    const data = await query('music.UserInfo.userInfoServer','GetLoginUserInfo',{})
    const info = obj(data.info)
    const blocks = [obj(info.base),info,data]
    let owner = '', name = ''
    for (const row of blocks) {
      owner ||= text(row.encrypt_uin) || text(row.encryptUin) || text(row.encryptedUin)
      name ||= text(row.nick) || text(row.nickname) || text(row.nickName)
    }
    if (!owner || !name) throw new Error('QQ 音乐未返回当前登录账号')
    return {owner, name}
  }

  async function list(offset: number): Promise<FavoriteResult> {
    const {owner} = await profile()
    const data = await query('music.srfDissInfo.DissInfo','CgiGetDiss',{
      dirid:favoriteDir, disstid:0, song_begin:offset, song_num:100, enc_host_uin:owner,
      userinfo:true, orderlist:true, tag:true
    })
    const dirId = obj(data.dirinfo).dirid ?? obj(data.dirInfo).dirId
    const raw = data.songlist
    if (!Array.isArray(raw) || (dirId != null && Number(dirId) !== favoriteDir)) {
      throw new Error('QQ 音乐没有返回「我喜欢」歌单')
    }
    const tracks = raw.map(qqTrack).filter((t): t is LibTrack => !!t)
    const end = offset + raw.length
    const total = Number(data.total_song_num ?? data.totalSongNum ?? end)
    const more = Number(data.hasmore) === 1 || end < total
    if (more && !raw.length || raw.length && !tracks.length || !Number.isSafeInteger(total) || total < 0) {
      throw new Error('QQ 音乐收藏数据不完整，请重新读取')
    }
    return {tracks,total,next: more ? end : undefined,
      note:tracks.length === raw.length ? undefined : 'QQ 音乐的部分收藏暂时不可用。'}
  }
  async function isLiked(mid: string) {
    const data = await query('music.musicasset.SongFavRead','IsSongFanByMid',{v_songMid:[mid]})
    const value = obj(data.m_fan)[mid]
    if (typeof value !== 'boolean') throw new Error('未能确认 QQ 音乐红心状态')
    return value
  }
  async function set(mid: string, liked: boolean) {
    if (!/^[a-zA-Z0-9]{5,40}$/.test(mid) || typeof liked !== 'boolean') throw new Error('QQ 音乐歌曲编号无效')
    const {owner} = await profile()
    if (await isLiked(mid) === liked) return
    const details = await query('music.pf_song_detail_svr','get_song_detail_yqq',{song_type:0,song_mid:mid})
    const track = obj(details.track_info)
    const songId = Number(track.id)
    if (!Number.isSafeInteger(songId) || songId < 1 || track.mid !== mid) throw new Error('无法核对 QQ 音乐歌曲编号')
    if ((await profile()).owner !== owner) throw new Error('QQ 音乐账号已切换，请刷新')
    const data = await query('music.musicasset.PlaylistDetailWrite', liked ? 'AddSonglist' : 'DelSonglist',
      {dirId:favoriteDir, v_songInfo:[{songId,songType:0}]})
    if (data.retCode !== 0 || await isLiked(mid) !== liked) throw new Error('QQ 音乐尚未确认更改，请刷新核对')
  }
  return {profile,list,set,isLiked}
}
