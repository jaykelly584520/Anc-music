// Only the two fixed entry points. Never load a file supplied by the renderer.
declare module '*folium-qishui-1.0.2/qishui/index.cjs' {
  export default function register(api: unknown): void
}
declare module '*folium-qishui-1.0.2/qishui/client.mjs' {
  export default function register(api: unknown): void
}
