/**
 * 在线歌词（v2.10.193）
 *
 * Folia 的「在线歌词」本质是：拿「歌名 + 歌手」去多个曲库搜，挑一条**与本地曲目
 * 同期、且带字级时间戳**的歌词，而不是只用本地库里那份行级 LRC。
 *
 * Anc 之前只对平台曲目调歌词接口，本地曲目（NAS 曲库）永远只吃 `/lyric/list`，
 * 库里没词就是 ♪，库里只有行级 LRC 就只能靠时长均分估字 —— 这就是「歌词对不上」
 * 的两个来源。这里补上多源检索：
 *
 *   网易云  /api/search/get/web  → /api/song/lyric（klyric 逐字 + lrc + tlyric 翻译）
 *   酷狗    lyrics.kugou.com/v1/search → download（KRC 逐字，中文歌覆盖率最高）
 *   QQ     client_search_cp → fcg_query_lyric_new（lrc + trans）
 *
 * 择优三条：标题/歌手像、**时长对得上**（错版本的头号原因）、有字级时间戳。
 * 三条都过不了阈值就返回 null，绝不把别的歌的歌词贴上来。
 */
import { req, UA } from '../platforms/api/http'
import { lyricKeyword } from './normalize'
import { fetchRankedLyrics } from './ranked'
import { usableOnlineLyric } from '../../shared/lyricParse'
import { lyricDoc as kugouDoc, searchLyric as kugouSearch } from '../platforms/api/kugou'
import { lyricDoc as qqDoc, searchSongList as qqSearch } from '../platforms/api/qq'

export type OnlineSource = 'netease' | 'kugou' | 'qq'

export interface OnlineLyricHit {
  source: OnlineSource
  title: string
  artist: string
  /** 原始歌词文本，交由渲染层 parseLyricText 解析（含字级标记） */
  raw: string
  /** 行级译文 LRC（`[mm:ss]译文`），没有就是空串 */
  translation: string
  format: 'krc' | 'lrc'
  wordLevel: boolean
  lineCount: number
  /** 平台给出的时长（秒），拿不到为 null */
  durationSec: number | null
  /** 与本地曲目的时长差（秒），拿不到为 null */
  durationGap: number | null
  score: number
}

/* ------------------------------------------------------------------ *
 * 文本归一与打分
 * ------------------------------------------------------------------ */

const PUNCT = /[\s\u3000·・.,'"“”‘’()（）[\]【】:：!！?？/\\|~\-—_+*&#@$%^&]/g

/** 比较用：去标点空格、全角转半角、去括号里的注释（原唱/cover/remix 这些后缀留着反而干扰） */
function norm(input: string): string {
  let s = lyricKeyword((input ?? '').normalize('NFKC')).toLowerCase()
  s = s.replace(/[（(][^)）]*[)）]/g, ' ')
  /* NAS 里的文件名常带音轨号：「01 富士山下」「03.晴天」「7、告白气球」。
     不去掉的话标题只能落到「部分命中」，跟别的歌抢分。只剥「1-3 位数字 + 分隔符 + 后面还有字」这种。 */
  s = s.replace(/^[0-9]{1,3}[-._、,，)）\s]+(?=[^0-9\s])/, '')
  s = s.replace(PUNCT, '')
  return s
}

/** 标题相似度：0 完全相同 / 1 包含 / 2 部分词命中 / 3 不像 */
function titleTier(target: string, candidate: string): 0 | 1 | 2 | 3 {
  const a = norm(target)
  const b = norm(candidate)
  if (!a || !b) return 3
  if (a === b) return 0
  if (b.includes(a) || a.includes(b)) return 1
  // 逐词命中：英文歌名常有 "Song (Live)" / "Song - Remastered" 这种差异
  const words = a.split(/[\s\-_]+/).filter((w) => w.length > 1)
  if (words.length && words.filter((w) => b.includes(w)).length / words.length >= 0.6) return 2
  return 3
}

function artistHit(target: string, candidate: string): boolean {
  const a = norm(target)
  const b = norm(candidate)
  if (!a || !b) return false
  return a === b || b.includes(a) || a.includes(b)
}

/** 候选打分：标题 70 / 歌手 30 / 时长 40 / 字级 35 / 行数 10，满分 185 */
function scoreOf(args: {
  title: string
  artist: string
  durationSec: number | null
  wordLevel: boolean
  lineCount: number
  targetTitle: string
  targetArtist: string
  targetDuration: number
}): { score: number; durationGap: number | null } {
  const { title, artist, durationSec, wordLevel, lineCount, targetTitle, targetArtist, targetDuration } = args
  let score = 0
  const tier = titleTier(targetTitle, title)
  if (tier === 0) score += 70
  else if (tier === 1) score += 40
  else if (tier === 2) score += 20
  else score -= 40

  if (artistHit(targetArtist, artist)) score += 30

  let gap: number | null = null
  if (durationSec != null && targetDuration > 0) {
    gap = Math.abs(durationSec - targetDuration)
    if (gap <= 2) score += 40
    else if (gap <= 5) score += 25
    else if (gap <= 10) score += 10
    else if (gap > 20) score -= 35
  }

  if (wordLevel) score += 35
  if (lineCount >= 10) score += 10
  return { score, durationGap: gap }
}

/** 有效歌词的判断：至少 3 行、有实字（不是「此歌曲由××APP提供」这种占位） */
function lineStats(raw: string): { lineCount: number; wordLevel: boolean } {
  if (!raw) return { lineCount: 0, wordLevel: false }
  const lines = raw.split(/\r?\n/).filter((l) => {
    const t = l.trim()
    if (!t) return false
    if (/^\[(ti|ar|al|by|offset|length|re|ve|krc|qq|hash|total|id|sign|mid|language):/i.test(t)) return false
    return /[\p{L}\p{N}]/u.test(t.replace(/^\[[\d:.\]]+/, ''))
  })
  const wordLevel = /<\d+,\d+/.test(raw) || /^\[\d{1,5},\d{1,5}\]/m.test(raw)
  return { lineCount: lines.length, wordLevel }
}

const PROMO = /此歌曲由|未音APP|音乐创作如此简单|下载酷狗|酷狗音乐APP|QQ音乐独家|未经许可|翻唱者|制作人[:：]?$/i

/**
 * 「这份词其实是别的版本」检测（v2.10.199）
 *
 * 实测酷狗歌词库挂着这样一份：搜索 `晴天 周杰伦` 返回的条目标题就是「晴天 / 周杰伦」，
 * 但歌词文件头写着 `[ti:晴天 (DJ 阿若版)]` `[ar:周杰伦、DJ阿若]` —— 是一首改编版。
 * 这种词贴到原曲上，字位看着对、节奏全错，用户感知就是「时间对不上」。
 * 所以拿文件自带的 [ti]/[ar] 头复核一次，命中改编标记就大幅扣分（不直接排除，
 * 万一用户听的就是那个版本，它仍可能靠其它分数活下来）。
 */
const ALT_VERSION = /(dj\s*[a-z]*版?|remix|混音|改编|翻唱|cover|伴奏|纯音乐|铃声|试听版|片段版|现场版|live\s*版|重制版?)/i

function versionPenalty(raw: string, targetTitle: string): number {
  const head = raw.slice(0, 2000)
  const meta = /^\[(ti|ar):([^\]]*)\]/gim
  let m: RegExpExecArray | null
  let penalty = 0
  while ((m = meta.exec(head)) !== null) {
    const value = m[2]?.trim() ?? ''
    if (!value) continue
    if (ALT_VERSION.test(value) && !ALT_VERSION.test(targetTitle)) penalty += 40
  }
  return Math.min(penalty, 60)
}

function tidyLines(raw: string): string {
  return raw
    .split(/\r?\n/)
    .filter((l) => !PROMO.test(l))
    .join('\n')
}

/* ------------------------------------------------------------------ *
 * 网易云
 * ------------------------------------------------------------------ */

const NE_BASE = 'https://music.163.com'
const NE_HEAD: Record<string, string> = {
  Referer: `${NE_BASE}/`,
  Origin: NE_BASE,
  'Content-Type': 'application/x-www-form-urlencoded',
  'User-Agent': UA
}

interface NeSong {
  id: number
  name: string
  artists: string
  durationSec: number | null
}

interface NeSearchSong {
  id: number
  name: string
  duration?: number
  dt?: number
  /** 老接口（search/get/web）叫 artists */
  artists?: { name: string }[]
  /** cloudsearch 叫 ar（歌手字段），实测两条接口只有其中一个会带 */
  ar?: { name: string }[]
}

async function neteaseSearch(keyword: string, cookie: string): Promise<NeSong[]> {
  const pick = (body: unknown): NeSong[] => {
    const songs = (body as { result?: { songs?: NeSearchSong[] } } | null)?.result?.songs ?? []
    return songs.map((s) => {
      /* `duration` 是毫秒；`dt` 是 cloudsearch 的分支字段，同样毫秒 */
      const ms = typeof s.duration === 'number' && s.duration > 0 ? s.duration : typeof s.dt === 'number' ? s.dt : 0
      const names = (s.artists ?? s.ar ?? []).map((a) => a.name)
      return {
        id: s.id,
        name: s.name ?? '',
        artists: names.join(' / '),
        durationSec: ms > 0 ? ms / 1000 : null
      }
    })
  }

  /* 老接口先上（匿名也能用）；限流/改版返回空时退到 cloudsearch，别让一个源挂了就少三源之一 */
  const legacy = `${NE_BASE}/api/search/get/web?csrf_token=&s=${encodeURIComponent(keyword)}&type=1&offset=0&limit=10`
  try {
    const r = await req(legacy, { headers: NE_HEAD, cookie, timeout: 3000 })
    const got = pick(r.json)
    if (got.length) return got
  } catch {
    /* 换下一个接口 */
  }
  const cloud = `${NE_BASE}/api/cloudsearch/pc?s=${encodeURIComponent(keyword)}&type=1&offset=0&limit=10`
  const r2 = await req(cloud, { headers: NE_HEAD, cookie, timeout: 3000 })
  if (r2.status !== 200 || !r2.json || Number((r2.json as { code?: number }).code ?? 200) !== 200)
    throw new Error('网易云歌词搜索暂不可用')
  return pick(r2.json)
}

/** 网易云歌词：klyric（逐字）> lrc（行级），tlyric 作译文 */
async function neteaseLyric(
  id: number,
  cookie: string
): Promise<{ raw: string; translation: string; format: 'krc' | 'lrc' } | null> {
  const url = `${NE_BASE}/api/song/lyric?id=${id}&lv=1&kv=1&tv=1`
  const r = await req(url, { headers: NE_HEAD, cookie, timeout: 3000 })
  if (r.status !== 200 || !r.json || Number((r.json as { code?: number }).code ?? 200) !== 200)
    throw new Error('网易云歌词暂不可用')
  const body = r.json as
    | { lrc?: { lyric?: string }; klyric?: { lyric?: string }; tlyric?: { lyric?: string } }
    | null
  const kly = (body?.klyric?.lyric ?? '').trim()
  const lrc = (body?.lrc?.lyric ?? '').trim()
  const trans = (body?.tlyric?.lyric ?? '').trim()
  /* 网易云的 klyric 与 KRC 同形：行首 `[mm:ss.xx]` + 尖括号 `<起始ms,时长ms,0>字`（相对行首） */
  if (kly && /<\d+,\d+/.test(kly)) return { raw: kly, translation: trans, format: 'krc' }
  if (lrc) return { raw: lrc, translation: trans, format: 'lrc' }
  return null
}

type FetchCandidate = () => Promise<Candidate | null>

export interface OnlineLyricResult {
  hit: OnlineLyricHit | null
  /** 有请求出错或超时，未命中时不能认定歌词不存在。 */
  incomplete: boolean
}

/* ------------------------------------------------------------------ *
 * 主入口
 * ------------------------------------------------------------------ */

interface Candidate extends Omit<OnlineLyricHit, 'durationGap' | 'score'> {
  durationGap: number | null
  score: number
}

interface LyricQuery {
  title: string
  artist: string
  /** 本地曲目时长（秒）；0 或未知就只按标题/歌手打分 */
  durationSec: number
  /** 已登录的网易云 cookie，可为空 */
  neteaseCookie?: string
  /**
   * 只要字级（v2.11.12）：后台补词用。
   * 置真时候选里只留 wordLevel 的，且不会因为「先来了一个整句高分候选」就提前收工 ——
   * 否则网易云 0.3s 给整句就把酷狗的 KRC 挤掉了，永远补不到逐字。
   */
  wordOnly?: boolean
}

export async function findOnlineLyric(args: LyricQuery): Promise<OnlineLyricHit | null> {
  return (await searchOnlineLyric(args)).hit
}

export async function searchOnlineLyric(args: LyricQuery): Promise<OnlineLyricResult> {
  const title = (args.title ?? '').trim()
  const artist = (args.artist ?? '').trim()
  if (!title) return { hit: null, incomplete: false }
  const keyword = [title, artist].filter(Boolean).map(lyricKeyword).join(' ')
  const targetDuration = Number(args.durationSec) > 0 ? Number(args.durationSec) : 0
  const cookie = args.neteaseCookie ?? ''
  const wordOnly = Boolean(args.wordOnly)

  // 每个音源独立计时。补逐字时不向只返回整句歌词的接口发请求。
  const activeJobs = [
    fetchRankedLyrics(neteaseCandidates(keyword, cookie, title, artist, targetDuration), 3500),
    fetchRankedLyrics(kugouCandidates(keyword, title, artist, targetDuration), 2500)
  ]
  if (!wordOnly) activeJobs.push(fetchRankedLyrics(qqCandidates(keyword, title, artist, targetDuration), 1200))

  /**
   * 先到先得（v2.10.198 第二轮）
   *
   * 上一版是「等三个源全回来才择优」，那等于每首歌都要等最慢的那个源 ——
   * 实测网易 0.3s 就出词，却要陪着 1.5～2.5s 的酷狗一起等，用户感知还是「慢」。
   * 现在：只要有一个源给出高置信度结果（标题精确 + 歌手对上 + 时长差 ≤2s）就立刻返回；
   * 没有高置信度结果时才等齐三源，按分数择优。分数不够 55 的照旧判「没歌词」。
   */
  const CONFIDENT_SCORE = 145
  return await new Promise<OnlineLyricResult>((resolve) => {
    const collected: Candidate[] = []
    let incomplete = false
    const t0 = Date.now()
    let finished = 0
    let done = false

    const pickBest = (list: Candidate[]): OnlineLyricHit | null => {
      /* 时长对不上超过 20 秒的一律出局：那是另一个版本/另一首歌，贴上去只会「唱错词」。
         全出局就直接返回 null —— 宁可这次没词（用户可切「只用本地」或手动重抓），
         也不要把错版本的词贴上去，那比没有更糟。 */
      let usable = list.filter((c) =>
        (c.durationGap == null || c.durationGap <= 20) && titleTier(title, c.title) < 3
      )
      // 同名翻唱不能仅靠逐字加分挤掉原唱。后台升级时更不能用它覆盖整句词。
      if (artist && artist !== '未知艺人') {
        const sameArtist = usable.filter((c) => artistHit(artist, c.artist))
        if (wordOnly || sameArtist.length) usable = sameArtist
      }
      /* 后台补词模式：整句候选一概不要，只留带字级时间戳的 */
      if (wordOnly) usable = usable.filter((c) => c.wordLevel)
      const best = usable.sort((a, b) => b.score - a.score)[0]
      if (!best || best.score < 55) return null
      return {
        source: best.source,
        title: best.title,
        artist: best.artist,
        raw: best.raw,
        translation: best.translation,
        format: best.format,
        wordLevel: best.wordLevel,
        lineCount: best.lineCount,
        durationSec: best.durationSec,
        durationGap: best.durationGap,
        score: best.score
      }
    }

    const finish = (): void => {
      if (done) return
      done = true
      resolve({ hit: pickBest(collected), incomplete })
    }

    for (const job of activeJobs) {
      void job.then(({ candidates: list, incomplete: failed }) => {
        if (done) return
        incomplete ||= failed
        collected.push(...list.filter(c => usableOnlineLyric(c.raw, targetDuration || c.durationSec || 0)))
        finished += 1
        if (process.env['ANC_LYRIC_DEBUG']) {
          /* 只在显式开环境变量时打，正常使用零日志 */
          console.log(
            `[lyric] 第 ${finished} 个源回来 ${Date.now() - t0}ms，候选 ${list.length} 个：` +
              list.map((c) => `${c.source}${c.wordLevel ? '·逐字' : '·整句'} score=${c.score} gap=${c.durationGap}`).join(' | ')
          )
        }
        const hit = pickBest(collected)
        /* 「高置信度」必须带时长核对：标题歌手再对，也可能撞上同名的翻唱/现场版；
           只有「时长差 ≤2s」这一档才算真对上了这个文件，才值得提前收工。 */
        if (hit && hit.score >= CONFIDENT_SCORE && hit.durationGap != null && hit.durationGap <= 2 &&
          titleTier(title, hit.title) === 0 && artistHit(artist, hit.artist)) finish()
        else if (finished >= activeJobs.length) finish()
      })
    }
  })
}

async function neteaseCandidates(
  keyword: string,
  cookie: string,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number
): Promise<FetchCandidate[]> {
  const songs = await neteaseSearch(keyword, cookie)
  /* 只对打分靠前的 3 首请求歌词正文，省流量也省时间 */
  const ranked = songs
    .map((s) => ({ s, ...scoreOf({
      title: s.name,
      artist: s.artists,
      durationSec: s.durationSec,
      wordLevel: false,
      lineCount: 0,
      targetTitle,
      targetArtist,
      targetDuration
    }) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)

  return ranked.map((item) => async (): Promise<Candidate | null> => {
    const doc = await neteaseLyric(item.s.id, cookie)
    if (!doc) return null
    const raw = tidyLines(doc.raw)
    const stats = lineStats(raw)
    if (stats.lineCount < 3) return null
    const graded = scoreOf({
      title: item.s.name,
      artist: item.s.artists,
      durationSec: item.s.durationSec,
      wordLevel: stats.wordLevel,
      lineCount: stats.lineCount,
      targetTitle,
      targetArtist,
      targetDuration
    })
    return {
      source: 'netease',
      title: item.s.name,
      artist: item.s.artists,
      raw,
      translation: doc.translation,
      format: stats.wordLevel ? 'krc' : 'lrc',
      wordLevel: stats.wordLevel,
      lineCount: stats.lineCount,
      durationSec: item.s.durationSec,
      ...graded,
      /* 文件头 [ti]/[ar] 指向改编/翻唱版就扣分（详见 versionPenalty） */
      score: graded.score - versionPenalty(raw, targetTitle)
    }
  })
}

async function kugouCandidates(
  keyword: string,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number
): Promise<FetchCandidate[]> {
  const list = await kugouSearch(keyword)
  /* 酷狗歌词库翻唱/代唱多，先按「标题+歌手」粗排，只对前 3 条拉正文 */
  const preRanked = list
    .map((c) => ({
      c,
      ...scoreOf({
        title: c.title,
        artist: c.artist,
        durationSec: null,
        wordLevel: false,
        lineCount: 0,
        targetTitle,
        targetArtist,
        targetDuration
      })
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
  return preRanked.map((item) => async (): Promise<Candidate | null> => {
    const c = item.c
    const doc = await kugouDoc(c.id, c.accesskey)
    const raw = tidyLines(doc.lrc ?? '')
    const stats = lineStats(raw)
    if (stats.lineCount < 3) return null
    /* 酷狗歌词库没有可靠时长，只能按时长差为 null 处理（不算加分也不扣分） */
    const graded = scoreOf({
      title: c.title,
      artist: c.artist,
      durationSec: null,
      wordLevel: stats.wordLevel,
      lineCount: stats.lineCount,
      targetTitle,
      targetArtist,
      targetDuration
    })
    return {
      source: 'kugou',
      title: c.title,
      artist: c.artist,
      raw,
      translation: '',
      format: doc.format === 'krc' ? 'krc' : 'lrc',
      wordLevel: stats.wordLevel,
      lineCount: stats.lineCount,
      durationSec: null,
      ...graded,
      /* 文件头 [ti]/[ar] 指向改编/翻唱版就扣分（详见 versionPenalty） */
      score: graded.score - versionPenalty(raw, targetTitle)
    }
  })
}

async function qqCandidates(
  keyword: string,
  targetTitle: string,
  targetArtist: string,
  targetDuration: number
): Promise<FetchCandidate[]> {
  const songs = await qqSearch(keyword)
  const ranked = songs
    .map((s) => ({ s, ...scoreOf({
      title: s.title,
      artist: s.artist,
      durationSec: s.durationSec,
      wordLevel: false,
      lineCount: 0,
      targetTitle,
      targetArtist,
      targetDuration
    }) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 2)

  return ranked.map((item) => async (): Promise<Candidate | null> => {
    const doc = await qqDoc(item.s.songmid)
    const raw = tidyLines(doc.lrc ?? '')
    const stats = lineStats(raw)
    if (stats.lineCount < 3) return null
    const graded = scoreOf({
      title: item.s.title,
      artist: item.s.artist,
      durationSec: item.s.durationSec,
      wordLevel: stats.wordLevel,
      lineCount: stats.lineCount,
      targetTitle,
      targetArtist,
      targetDuration
    })
    return {
      source: 'qq',
      title: item.s.title,
      artist: item.s.artist,
      raw,
      translation: doc.translation ?? '',
      format: stats.wordLevel ? 'krc' : 'lrc',
      wordLevel: stats.wordLevel,
      lineCount: stats.lineCount,
      durationSec: item.s.durationSec,
      ...graded,
      /* 文件头 [ti]/[ar] 指向改编/翻唱版就扣分（详见 versionPenalty） */
      score: graded.score - versionPenalty(raw, targetTitle)
    }
  })
}
