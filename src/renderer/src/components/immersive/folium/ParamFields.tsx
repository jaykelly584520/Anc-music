/**
 * Folium 参数渲染器（v2.10.89）
 *
 * 结构照 Folia 的歌词样式面板（对照它自己的 `FoliumParamFields-B3_pvHxr.js` 与面板截图）：
 *   一组 = 一个卡片（标签在外面的灰色小标题 + 圆角深色块里若干行）
 *   数值行 = 上"标签 …… 值"、下一条滑杆
 *   开关行 = 左标签、右 iOS 胶囊（44×24，白圆 20）
 *   下拉行 = 左标签、右紧凑下拉
 *
 * 一档参数再多也是同一套行，面板不认识"力场强度"是什么，只认识 number/boolean/select。
 */
import { type ChangeEvent, Fragment, useMemo } from 'react'
import {
  type FoliumParam,
  type FoliumParamGroup,
  type FoliumValues,
  formatValue,
  groupParams
} from './param'

export interface FoliumParamFieldsProps {
  schema: FoliumParam[]
  values: FoliumValues
  disabled?: boolean
  onLabel?: string
  offLabel?: string
  onChange: (key: string, value: number | string | boolean) => void
  renderSecretField?: (param: FoliumParam) => React.JSX.Element | null
}

function NumberRow({
  param,
  value,
  disabled,
  onChange
}: {
  param: FoliumParam
  value: number | string | boolean
  disabled: boolean
  onChange: (v: number) => void
}): React.JSX.Element {
  const n = typeof value === 'number' ? value : Number(param.defaultValue ?? param.min ?? 0)
  const min = param.min ?? 0
  const max = param.max ?? 100
  const step = param.step ?? 0.01
  const dead = disabled || Boolean(param.inert)
  const read = (e: ChangeEvent<HTMLInputElement>): void => onChange(e.target.valueAsNumber)
  return (
    <div className="fol-row" title={param.description ?? param.label}>
      <div className="fol-row-head">
        <span className="fol-row-label">{param.label}</span>
        <span className="fol-row-val">{Number.isFinite(n) ? formatValue(param, n) : '—'}</span>
      </div>
      <input
        className="fol-range"
        type="range"
        min={min}
        max={max}
        step={step}
        value={Number.isFinite(n) ? n : min}
        disabled={dead}
        onChange={read}
        aria-label={param.label}
      />
      {param.inert ? <span className="fol-inert">{param.inert}</span> : null}
    </div>
  )
}

function BooleanRow({
  param,
  value,
  disabled,
  onChange
}: {
  param: FoliumParam
  value: number | string | boolean
  disabled: boolean
  onChange: (v: boolean) => void
}): React.JSX.Element {
  const on = typeof value === 'boolean' ? value : Boolean(param.defaultValue)
  const dead = disabled || Boolean(param.inert)
  return (
    <div className="fol-row fol-row-line" title={param.description ?? param.label}>
      <span className="fol-row-label">{param.label}</span>
      <button
        type="button"
        className={`fol-switch ${on ? 'is-on' : 'is-off'}`}
        role="switch"
        aria-checked={on}
        aria-label={param.label}
        disabled={dead}
        onClick={() => onChange(!on)}
      >
        <i className="fol-knob" />
      </button>
      {param.inert ? <span className="fol-inert">{param.inert}</span> : null}
    </div>
  )
}

function SelectRow({
  param,
  value,
  disabled,
  onChange
}: {
  param: FoliumParam
  value: number | string | boolean
  disabled: boolean
  onChange: (v: string) => void
}): React.JSX.Element {
  const dead = disabled || Boolean(param.inert)
  const options = param.options ?? []
  const current = typeof value === 'string' ? value : String(param.defaultValue ?? '')
  return (
    <div className="fol-row fol-row-line" title={param.description ?? param.label}>
      <span className="fol-row-label">{param.label}</span>
      <select
        className="fol-select"
        value={current}
        disabled={dead}
        onChange={(e) => onChange(e.target.value)}
        aria-label={param.label}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      {param.inert ? <span className="fol-inert">{param.inert}</span> : null}
    </div>
  )
}

function ColorRow({
  param,
  value,
  disabled,
  onChange
}: {
  param: FoliumParam
  value: number | string | boolean
  disabled: boolean
  onChange: (v: string) => void
}): React.JSX.Element {
  const dead = disabled || Boolean(param.inert)
  const color = typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value) ? value : '#ffffff'
  return (
    <div className="fol-row fol-row-line" title={param.description ?? param.label}>
      <span className="fol-row-label">{param.label}</span>
      <div className="fol-color">
        <span className="fol-color-hex">{color.toUpperCase()}</span>
        <input
          className="fol-color-input"
          type="color"
          value={color}
          disabled={dead}
          onChange={(e) => onChange(e.target.value)}
          aria-label={param.label}
        />
        <i className="fol-color-chip" style={{ background: color }} aria-hidden="true" />
      </div>
      {param.inert ? <span className="fol-inert">{param.inert}</span> : null}
    </div>
  )
}

function TextRow({
  param,
  value,
  disabled,
  onChange
}: {
  param: FoliumParam
  value: number | string | boolean
  disabled: boolean
  onChange: (v: string) => void
}): React.JSX.Element {
  const dead = disabled || Boolean(param.inert)
  return (
    <div className="fol-row" title={param.description ?? param.label}>
      <div className="fol-row-head">
        <span className="fol-row-label">{param.label}</span>
      </div>
      <input
        className="fol-input"
        type="text"
        value={typeof value === 'string' ? value : ''}
        placeholder={param.placeholder}
        disabled={dead}
        onChange={(e) => onChange(e.target.value)}
        aria-label={param.label}
      />
      {param.inert ? <span className="fol-inert">{param.inert}</span> : null}
    </div>
  )
}

function PictureSelectRow({
  param,
  value,
  disabled,
  onChange
}: {
  param: FoliumParam
  value: number | string | boolean
  disabled: boolean
  onChange: (v: string) => void
}): React.JSX.Element {
  const dead = disabled || Boolean(param.inert)
  const options = param.options ?? []
  const current = typeof value === 'string' ? value : String(param.defaultValue ?? '')
  const cols = param.pictureColumns ?? 3
  return (
    <div className="fol-row" title={param.description ?? param.label}>
      <div className="fol-row-head">
        <span className="fol-row-label">{param.label}</span>
      </div>
      <div
        className="fol-pics"
        style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}
        role="radiogroup"
        aria-label={param.label}
      >
        {options.map((o) => (
          <button
            key={o.value}
            type="button"
            role="radio"
            aria-checked={current === o.value}
            className="fol-pic"
            data-on={current === o.value}
            disabled={dead}
            onClick={() => onChange(o.value)}
          >
            <i className="fol-pic-art" style={param.pictures?.[o.value]} aria-hidden="true" />
            <span className="fol-pic-label">{o.label}</span>
          </button>
        ))}
      </div>
      {param.inert ? <span className="fol-inert">{param.inert}</span> : null}
    </div>
  )
}

function Field({
  param,
  value,
  disabled,
  onChange
}: {
  param: FoliumParam
  value: number | string | boolean
  disabled: boolean
  onChange: (key: string, v: number | string | boolean) => void
}): React.JSX.Element {
  switch (param.type) {
    case 'number':
      return (
        <NumberRow param={param} value={value} disabled={disabled} onChange={(v) => onChange(param.key, v)} />
      )
    case 'text':
      return <TextRow param={param} value={value} disabled={disabled} onChange={(v) => onChange(param.key, v)} />
    case 'boolean':
      return (
        <BooleanRow param={param} value={value} disabled={disabled} onChange={(v) => onChange(param.key, v)} />
      )
    case 'select':
      return param.pictures ? (
        <PictureSelectRow param={param} value={value} disabled={disabled} onChange={(v) => onChange(param.key, v)} />
      ) : (
        <SelectRow param={param} value={value} disabled={disabled} onChange={(v) => onChange(param.key, v)} />
      )
    case 'color':
      return <ColorRow param={param} value={value} disabled={disabled} onChange={(v) => onChange(param.key, v)} />
    default:
      return <Fragment />
  }
}

/** 条件显示判定（Folia 面板里 `n.effect===`dithering`&&<Ao/>` 的同义） */
function isVisible(p: FoliumParam, values: FoliumValues): boolean {
  if (!p.when) return true
  const v = values[p.when.key]
  if (p.when.equals === undefined) return Boolean(v)
  return v === p.when.equals
}

export function FoliumParamFields({
  schema,
  values,
  disabled = false,
  onChange,
  renderSecretField
}: FoliumParamFieldsProps): React.JSX.Element {
  const visible = useMemo(() => schema.filter((p) => isVisible(p, values)), [schema, values])
  const groups = useMemo<FoliumParamGroup[]>(() => groupParams(visible), [visible])
  return (
    <div className="fol-cards">
      {groups.map((g, gi) => (
        <section className="fol-card" key={g.title ?? `__plain_${gi}`}>
          {g.title ? <div className="fol-card-title">{g.title}</div> : null}
          <div className="fol-rows">
            {g.params.map((p) =>
              p.secret && renderSecretField ? (
                <Fragment key={p.key}>{renderSecretField(p)}</Fragment>
              ) : (
                <Field
                  key={p.key}
                  param={p}
                  value={values[p.key] ?? p.defaultValue ?? ''}
                  disabled={disabled}
                  onChange={onChange}
                />
              )
            )}
          </div>
        </section>
      ))}
    </div>
  )
}

export default FoliumParamFields
