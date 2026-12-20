import { Converter } from 'opencc-js/t2cn'

let simplify: ((input: string) => string) | undefined

/** 只规范化检索关键字与匹配键，保留曲库和歌词原本的字形。 */
export function lyricKeyword(text: string): string {
  if (!/\p{Script=Han}/u.test(text) || /[\u3040-\u30ff]/.test(text)) return text
  simplify ??= Converter({ from: 'tw', to: 'cn' })
  return simplify(text)
}
