import type { ImmStyleKey } from '../../store'
import { STYLE_PREVIEW } from '../immSwatch'
import { STYLE_LABEL, STYLE_SWATCH } from './registry'

// The card's image is already cached. Show the selected style until its first
// frame, even if a shader or a dynamic import takes several seconds.
export default function PreviewLoading({ mode }: { mode: ImmStyleKey }): React.JSX.Element {
  const image = STYLE_PREVIEW[mode]
  return <div className="anc-stage-arriving style-loading" role="status" data-loading-style={mode}
    style={{ background: image ? 'center / cover url("' + image + '")' : STYLE_SWATCH[mode] }}>
    <span>正在加载{STYLE_LABEL[mode]}…</span>
  </div>
}
