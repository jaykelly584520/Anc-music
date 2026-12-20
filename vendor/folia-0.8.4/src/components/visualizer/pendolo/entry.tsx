// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';
import { BEAT_EFFECT_IDS } from '../../../services/beatFx/beatEffects';
import PendoloSettingsPanel from './PendoloSettingsPanel';

const VisualizerPendolo = React.lazy(() => import('./VisualizerPendolo'));

// src/components/visualizer/pendolo/entry.tsx

export default defineVisualizer({
    mode: 'pendolo',
    order: 100,
    labelKey: 'ui.visualizerPendolo',
    labelFallback: 'Pendolo',
    previewSeed: 'pendolo',
    previewStartOffset: 0,
    // 时计：左侧齿轮，右侧歌词

    seeksOnLineClick: true,
    // 智能动感模式: the dial plays the track's drum hits once its drum stem is read (htdemucs_gpu,
    // usePendoloBeatFx.ts). The clockwork stepping on beat_this' beats (PendoloClockworkCanvas.tsx)
    // is retired, its code kept: the user set it aside on 2026-10-17.
    beatEffects: [
        {
            id: BEAT_EFFECT_IDS.pendoloDrumhead,
            nameKey: 'options.beatEffect_pendoloDrumhead',
            descKey: 'options.beatEffect_pendoloDrumheadDesc',
            source: 'drums',
        },
        {
            id: BEAT_EFFECT_IDS.pendoloGearBeats,
            nameKey: 'options.beatEffect_pendoloGearBeats',
            descKey: 'options.beatEffect_pendoloGearBeatsDesc',
            source: 'beats',
            retired: true,
        },
    ],
    // The song-scoped seed resets Pendolo's lyric rail state before the next track starts.
    render: props => <VisualizerPendolo key={props.seed} {...props} />,
    renderSettingsPanel: props => <PendoloSettingsPanel {...props} />,

});
