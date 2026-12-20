// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';
import { nebbiaBackgroundConfig, nebbiaBeatEffectOnScreen, nebbiaShowsBackground } from './nebbiaBehind';
import NebbiaSettingsPanel, { NEBBIA_APPEAR_LABEL_KEYS, NEBBIA_FADE_LABEL_KEYS } from './NebbiaSettingsPanel';
import nebbiaTuning from './tuning';

import { BEAT_EFFECT_IDS } from '../../../services/beatFx/beatEffects';

const VisualizerNebbia = React.lazy(() => import('./VisualizerNebbia'));

// src/components/visualizer/nebbia/entry.tsx
// Registers 雾笺 (Nebbia): writing lyrics with a fingertip on the fogged-up window of a bus on a rainy night.
// Each character is written stroke by stroke in its stroke order and wipes the fog clear onto the city
// outside; beads gather along the wipe, drops run down, the fog creeps back. Raindrops hit the glass with
// the vocal, and two spotlights from the street follow the character being sung.

// 播放页的两个小按钮按这几组常用搭配轮换（设置里可以随意组合；不是其中哪一组时显示「自定义」）

/** 当前搭配在预设里的位置；不在里面是 -1。 */

export default defineVisualizer({
    mode: 'nebbia',
    order: 29,
    labelKey: 'ui.visualizerNebbia',
    labelFallback: '雾笺',
    previewSeed: 'nebbia',
    previewStartOffset: 0,
    // 雾笺：一扇窗，雾上手指写的一笔，几颗水珠

    // 画面自己画窗外的夜景时不要共用背景；窗外选了共用背景、或播放页透明时照常画它（nebbiaBehind.ts）。
    background: nebbiaBackgroundConfig,
    showsBackground: nebbiaShowsBackground,
    usesWordSegmentation: true,
    // 智能动感模式, 疏雨轻车: one effect, two parts, both off the htdemucs run (`source: 'stems'`).
    // - rain (雨点强度): the rain follows the vocal stem (analysis/vocalEnvelope.ts) - small drops as
    //   dense as the voice is loud, a big one on every sung onset; its strength scales the density and
    //   the big drops' size. Until the track is analysed it follows the 1-3.5 kHz band of the mix.
    // - bump (颠簸强度): the bus jolts on the kicks (nebbiaDrumBumps.ts) instead of at random;
    //   its strength scales the jolts. A drumless or not yet analysed track keeps the random ones.
    // 舞潮踏拍, off Beat This!' beats, the aquarium's own (nebbiaAquarium.ts): the jellyfish pulse, the seaweed
    // sways, a row of big bubbles rises from the sand (no random big bubbles while it is on) and the spotlight's pool swells on each beat, one strength each. Counted only while the
    // aquarium is chosen (drawn, or refracted in the drops on a see-through page), and 疏雨轻车 only while it is not - the aquarium has no rain on the glass and no bumps
    // (beatEffectOnScreen).
    beatEffects: [
        {
            id: BEAT_EFFECT_IDS.nebbiaDrizzleRide,
            nameKey: 'options.beatEffect_nebbiaDrizzleRide',
            descKey: 'options.beatEffect_nebbiaDrizzleRideDesc',
            source: 'stems',
            parts: [
                { key: 'rain', nameKey: 'options.beatEffectPart_nebbiaRain' },
                { key: 'bump', nameKey: 'options.beatEffectPart_nebbiaBump' },
            ],
        },
        {
            id: BEAT_EFFECT_IDS.nebbiaAquaBeat,
            nameKey: 'options.beatEffect_nebbiaAquaBeat',
            descKey: 'options.beatEffect_nebbiaAquaBeatDesc',
            source: 'beats',
            parts: [
                { key: 'jelly', nameKey: 'options.beatEffectPart_nebbiaJelly' },
                { key: 'weed', nameKey: 'options.beatEffectPart_nebbiaWeed' },
                { key: 'bubble', nameKey: 'options.beatEffectPart_nebbiaBubble' },
                { key: 'spot', nameKey: 'options.beatEffectPart_nebbiaSpot' },
            ],
        },
    ],
    beatEffectOnScreen: nebbiaBeatEffectOnScreen,
    // Its shaders compile in the background (cold, about a second on D3D11): at once when it is the saved
    // style, otherwise once the app is idle, so the first switch to it finds them in the GPU cache.
    prewarmWhenIdle: true,
    prewarm: () => {
        void import('./nebbiaShaderWarmup')
            .then(module => module.warmNebbiaShaders())
            .catch(error => console.warn('[Nebbia] shader warm-up did not load', error));
    },
    // Deliberately unkeyed on the seed: the runtime takes a track change in place (createNebbiaRuntime.ts).
    render: props => <VisualizerNebbia {...props} nebbiaTuning={nebbiaTuning.read(props.visualizerTunings)} />,
    renderSettingsPanel: props => <NebbiaSettingsPanel {...props} />,

});
