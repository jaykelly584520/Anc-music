import { SungText } from '../../SungText'
import type { ImmStyleDef, ImmSceneCtx } from '../types'
import { boolOf, numOf, useVisualizerValues } from '../folium/visualizerStore'
import { STYLE_SWATCH } from '../../immSwatch'
import BravaisWall, { BRAVAIS_DENSITY_LABEL, type BravaisDensity } from '../../BravaisWall'

import type { LrcLine } from '../../../types'

function KaraokeLyric({ lines, active, scale, neighbors, previewTime }: {
  lines: LrcLine[]; active: number; scale: number; neighbors: boolean; previewTime?: number
}): React.JSX.Element {
  const line = lines[active]
  return (
    <div className="imm-brava-lyric" data-empty={!lines.length ? '1' : undefined}>
      {neighbors && <p className="imm-brava-lp">{lines[active - 1]?.text}</p>}
      <p className="imm-brava-lc" style={{fontSize: `calc(clamp(19px, 2vw, 34px) * ${scale})`}}>
        {line?.text ? <SungText {...line} until={lines[active + 1]?.time} previewTime={previewTime} /> : '\u266a'}
      </p>
      {neighbors && <p className="imm-brava-ln">{lines[active + 1]?.text}</p>}
    </div>
  )
}

/**
 * 无尽磁贴：整库封面铺成一面墙，拖动浏览、点一张就播、闲置自己漂。
 * 墙本身是 3D 的（BravaisWall 逐卡 translateZ + 相机透视），这一档只负责歌词、信息与密度菜单。
 */
function TileScene({
    covers,
    renderLevel,
    renderScale,
    currentCover,
    playing,
    fx,
    density,
    onPickCover,
    onToggle,
    lines,
    active, currentTime, samplePreview, fontScale, hideLyrics
  }: ImmSceneCtx): React.JSX.Element {
  const settings = useVisualizerValues('bravais')
  return (
    <>
      <BravaisWall
        covers={covers}
        level={renderLevel}
        scale={renderScale}
        currentIndex={currentCover}
        playing={playing}
        drift={11 * fx * numOf(settings, 'glide', 1)}
        density={density as BravaisDensity}
        onPick={boolOf(settings, 'selectCover', true) ? onPickCover : () => {}}
        onToggle={onToggle}
      />
      <div className="imm-brava-depth" aria-hidden="true" />
      <div className="imm-brava-scrim" aria-hidden="true" style={{opacity:numOf(settings, 'depthShade', 1)}} />
      {/* 墙铺满整屏后壳不再画信息列与歌词，两者都由这一档自己填 */}
      <div className="imm-brava-veil" aria-hidden="true" />
      {!hideLyrics && <KaraokeLyric lines={lines} active={active} neighbors={boolOf(settings, 'showNeighbors', true)}
        scale={fontScale} previewTime={samplePreview ? currentTime : undefined} />}
    </>
  )
}

const bravais: ImmStyleDef = {
  key: 'bravais',
  label: '无尽磁贴',
  order: 140,
  swatch: STYLE_SWATCH.bravais,
  needsLibrary: true,
  plainFrame: true,
  Scene: ctx => <TileScene {...ctx} />,
  menu: ({ density, setDensity }) => [
    {
      key: 'density',
      label: '封面密度',
      items: (['dense', 'mid', 'large'] as BravaisDensity[]).map((k) => ({
        key: k,
        label: BRAVAIS_DENSITY_LABEL[k]
      })),
      current: density,
      onPick: setDensity
    }
  ]
}
export default bravais
