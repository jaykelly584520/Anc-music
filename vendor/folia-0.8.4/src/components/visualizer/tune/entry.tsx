// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';
import { BEAT_EFFECT_IDS } from '../../../services/beatFx/beatEffects';

import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';

import tuning, { characters, nextScene, type TuneTuning } from './tuning';

// One Pixi stage survives track changes so the old scenery can dissolve into the new one.
const Tune = React.lazy(() => import('./VisualizerTune'));

const SettingsPanel = React.lazy(() => import('./TuneSettingsPanel'));

export default defineVisualizer({
    mode: 'tune',
    // 排在所有样式最前面（商籁是 10）；只是展示顺序，默认样式仍是 DEFAULT_VISUALIZER_MODE（classic）
    order: 5,
    labelKey: 'ui.visualizerTune',
    labelFallback: 'Tune',
    previewSeed: 'tune',
    previewStartOffset: 0,
    background: false,
    // 调谐：上面一行飘过的歌词，下面一个小角色站在地平线上

    // 角色随拍：点头、踏步、跳都踩在 beat_this 的拍点上；没有节拍表时按低音起音估拍子（mood.ts）
    beatEffects: [
        {
            id: BEAT_EFFECT_IDS.tuneActorBeat,
            nameKey: 'options.beatEffect_tuneActorBeat',
            descKey: 'options.beatEffect_tuneActorBeatDesc',
            source: 'beats',
        },
    ],
    render: props => <Tune {...props} {...tuning.read(props.visualizerTunings)} />,
    renderSettingsPanel: props => (
        <React.Suspense fallback={null}>
            <SettingsPanel {...props} />
        </React.Suspense>
    ),

});
