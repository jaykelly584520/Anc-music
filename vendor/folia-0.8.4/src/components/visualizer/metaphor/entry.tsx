// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { BEAT_EFFECT_IDS } from '../../../services/beatFx/beatEffects';

import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';
import metaphorTuning from './tuning';

const VisualizerMetaphor = React.lazy(() => import('./VisualizerMetaphor'));
// 面板也按需加载：它的「渲染」一组读设置 store，store 又认注册表，直接 import 会把这个 entry 接进那个循环依赖的环里
const MetaphorSettingsPanel = React.lazy(() => import('./MetaphorSettingsPanel'));

// src/components/visualizer/metaphor/entry.tsx
// Registers 隐喻 (Metaphor), a three.js style in the manner of a conceptual, experimental lyric animation: the lyrics and the
// ornaments around them are amorphous ink — metaballs and glyphs drawn into one field and thresholded, so they fuse and part —
// developed through a flow field, a halftone screen and a coarse sandpaper grain. Everything in it is slow. The picture moves by
// editing, not by tweening: a shot list compiled from the song cuts hard between camera positions on the sung words (wide, close,
// macro, dutch, far with empty paper, a pull-back at the end of a line). The camera always faces the page — no yaw or pitch — and
// inside a shot it only creeps; a move that covers distance (following a word, pulling back, crashing in) is done as a few jump
// cuts on the words. The ink does not drip: blobs collide like beams in an accelerator and throw fragments out on spiral tracks.

export default defineVisualizer({
    mode: 'metaphor',
    order: 29.5,
    labelKey: 'ui.visualizerMetaphor',
    labelFallback: '隐喻',
    previewSeed: 'metaphor',
    previewStartOffset: 0,
    // 隐喻：两颗融在一起的墨球，旁边一小滴，底下一排网点

    // 画面自己铺纸：不要共用背景。播放页透明时纸不画（VisualizerMetaphor.tsx 的 seeThrough）。
    background: false,
    usesWordSegmentation: true,
    beatEffects: [
        {
            id: BEAT_EFFECT_IDS.metaphorAnnihilation,
            nameKey: 'options.beatEffect_metaphorAnnihilation',
            descKey: 'options.beatEffect_metaphorAnnihilationDesc',
            source: 'beats',
        },
    ],
    // Deliberately unkeyed on the seed: the runtime takes a track change in place (pixiRuntimeHost.ts).
    render: props => <VisualizerMetaphor {...props} metaphorTuning={metaphorTuning.read(props.visualizerTunings)} />,
    renderSettingsPanel: props => (
        <React.Suspense fallback={null}>
            <MetaphorSettingsPanel {...props} />
        </React.Suspense>
    ),

    ownFontSizeNoticeKey: 'options.metaphorFontSizeAutoNotice',
});
