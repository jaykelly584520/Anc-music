// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React, { useSyncExternalStore } from 'react';

import { BEAT_EFFECT_IDS } from '../../../services/beatFx/beatEffects';

import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';

import MachiSettingsPanel, {
    MACHI_SCENE_CHOICES,
    MACHI_SCENE_LABEL_KEYS,
    MACHI_TIME_LABEL_KEYS,
    MACHI_WEATHER_LABEL_KEYS,
} from './MachiSettingsPanel';
import machiTuning from './tuning';

const VisualizerMachi = React.lazy(() => import('./VisualizerMachi'));

// src/components/visualizer/machi/entry.tsx
// Registers 町景 (Machi), an experimental three.js style: procedural miniature dioramas of a Japanese town (a
// convenience-store street corner for now) whose signs carry the lyrics — the current line lit up word by word on
// an LED screen, the next line on an LED ticker, the song on the shop signs. The scene, time of day and weather are
// tuning (each can be "auto"), and so are a pinned camera view per scene, a slow camera drift and the depth of field; the theme's colours and icons
// repaint the "chain". The panel's camera button opens a viewfinder bar on the player page (MachiCameraBar) to frame the shot there.

/** 控制面板里的摄影机按钮：开关播放页上的取景控制条，打开时收起面板，让出画面。 */

export default defineVisualizer({
    mode: 'machi',
    order: 27,
    labelKey: 'ui.visualizerMachi',
    labelFallback: '町景',
    previewSeed: 'machi',
    previewStartOffset: 0,
    // 町景：一间小店，屋顶一块牌子，斜斜的雨

    // The scene draws its own sky: no shared background under it. On a see-through player page it leaves the sky out.
    background: false,
    // 智能动感模式 (engine/beatFx.ts): the neon and the lights swell on the beats; each kick rings a ripple out over
    // the wet ground and each snare flashes the lyric screen (htdemucs_gpu drum hits).
    beatEffects: [
        {
            id: BEAT_EFFECT_IDS.machiNeonPulse,
            nameKey: 'options.beatEffect_machiNeonPulse',
            descKey: 'options.beatEffect_machiNeonPulseDesc',
            source: 'beats',
        },
        {
            id: BEAT_EFFECT_IDS.machiDrumRipple,
            nameKey: 'options.beatEffect_machiDrumRipple',
            descKey: 'options.beatEffect_machiDrumRippleDesc',
            source: 'drums',
        },
        {
            id: BEAT_EFFECT_IDS.machiScreenFlash,
            nameKey: 'options.beatEffect_machiScreenFlash',
            descKey: 'options.beatEffect_machiScreenFlashDesc',
            source: 'drums',
        },
    ],
    // Deliberately unkeyed on the seed: the runtime takes a track change in place (pixiRuntimeHost.ts).
    render: props => <VisualizerMachi {...props} machiTuning={machiTuning.read(props.visualizerTunings)} />,
    renderSettingsPanel: props => <MachiSettingsPanel {...props} />,

    ownFontSizeNoticeKey: 'options.machiFontSizeAutoNotice',
});
