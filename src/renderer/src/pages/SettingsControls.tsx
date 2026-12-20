import type { ReactNode } from 'react'

export function Row({ name, hint, children }: { name: ReactNode; hint?: ReactNode; children?: ReactNode }): React.JSX.Element {
  return <div className="setting-row">
    <div className="pref-copy">
      <div className="setting-label">{name}</div>
      {hint && <div className="setting-hint">{hint}</div>}
    </div>
    {children && <div className="pref-action">{children}</div>}
  </div>
}

export function Choices<T extends string | number>({ name, value, options, change }: {
  name: string; value: T; options: readonly (readonly [T, string])[]; change: (v: T) => void
}): React.JSX.Element {
  return <div role="group" aria-label={name} className="seg">
    {options.map(([id, label]) => <button key={id} className={id === value ? 'active' : ''}
      aria-pressed={id === value} onClick={() => { if (id !== value) change(id) }}>{label}</button>)}
  </div>
}

export function Switch({ name, checked, change }: { name: string; checked: boolean; change: (v: boolean) => void }): React.JSX.Element {
  return <button type="button" className={checked ? 'toggle on' : 'toggle'} role="switch" aria-label={name}
    aria-checked={checked} onClick={() => change(!checked)} />
}
