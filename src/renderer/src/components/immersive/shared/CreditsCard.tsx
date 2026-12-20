import { memo } from 'react'

/**
 * 片尾卡：最后几秒，歌词退场，画面只留一张版式卡 —— 曲名 / 艺人 / 署名。
 * 不做花活，只用字号层级和一条细线。
 */
export default memo(function CreditsCard({
  title,
  artist,
  album,
  year
}: {
  title: string
  artist: string
  album?: string
  year?: string
}): React.JSX.Element {
  // 专辑名和艺人同名时（精选集常见）不重复印第二遍
  const albumLine = album && album !== artist ? album : undefined
  return (
    <div className="imm-credits" aria-hidden="true">
      <div className="cred-inner">
        <span className="cred-kicker">NOW PLAYING</span>
        <h2 className="cred-title">{title}</h2>
        <p className="cred-artist">{artist}</p>
        <i className="cred-rule" />
        {albumLine || year ? (
          <div className="cred-meta">
            {albumLine ? <span>{albumLine}</span> : null}
            {year ? <span>{year}</span> : null}
          </div>
        ) : null}
        <span className="cred-sign">有朝｜設計事務所</span>
      </div>
    </div>
  )
})
