import { Component, type ReactNode } from 'react'

// A device-specific WebGL or font failure must leave the transport and the picker usable.
export class StageBoundary extends Component<{ mode: string; children: ReactNode; fallback: ReactNode }> {
  state: { failed: string | null } = { failed: null }
  static getDerivedStateFromError() { return { failed: 'stage' } }
  componentDidUpdate(prev: { mode: string }) {
    if (this.state.failed && prev.mode !== this.props.mode) this.setState({ failed: null })
  }
  componentDidCatch(error: unknown) { console.error('歌词舞台渲染失败', this.props.mode, error) }
  render() { return this.state.failed ? <div className="anc-stage-error">{this.props.fallback}</div> : this.props.children }
}
