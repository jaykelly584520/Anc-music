// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import {
    DEFAULT_LATENT_BACKGROUND_TUNING,
    type LatentBackgroundColorSource,
    type LatentBackgroundDisplayMode,
} from '../../../../types';
import LatentBackground from './LatentBackground';
import LatentBackgroundSettingsCard from './LatentBackgroundSettingsCard';
import { defineVisualizerBackground } from '../definition';

import { BEAT_EFFECT_IDS } from '../../../../services/beatFx/beatEffects';

// src/components/visualizer/backgrounds/latent/entry.tsx
// Registers the cover-colored, audio-reactive Latent shell background.

export default defineVisualizerBackground({
    mode: 'latent',
    order: 35,
    labelKey: 'options.visualizerBackgroundModeLatent',
    labelFallback: 'Latent',
    // 隐现：上层像素点阵，下层流体

    // 智能动感模式: the beats replace the band onset in the speed pulse (LatentBackground.tsx).
    // Retired, its code kept: the user set it aside on 2026-10-17.
    beatEffects: [{
        id: BEAT_EFFECT_IDS.latentPulse,
        nameKey: 'options.beatEffect_latentPulse',
        descKey: 'options.beatEffect_latentPulseDesc',
        source: 'beats',
        retired: true,
    }],
    // No `song`: a new song's cover colours blend in place (blendMs).
    render: ({ config, theme, coverUrl, audioPower, audioBands, staticMode, paused, blendMs, blendProgress }) => (
        <LatentBackground
            theme={theme}
            coverUrl={coverUrl}
            audioPower={audioPower}
            audioBands={audioBands}
            staticMode={staticMode}
            paused={paused}
            tuning={config?.latent?.tuning}
            blendMs={blendMs}
            blendProgress={blendProgress}
        />
    ),
    renderSettingsPanel: ({ config, actions, ...props }) => (
        <LatentBackgroundSettingsCard
            {...props}
            tuning={config?.latent?.tuning ?? DEFAULT_LATENT_BACKGROUND_TUNING}
            onTuningChange={actions?.latent?.onTuningChange}
        />
    ),

});
