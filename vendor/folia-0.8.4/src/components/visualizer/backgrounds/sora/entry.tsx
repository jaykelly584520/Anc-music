// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { DEFAULT_SORA_BACKGROUND_TUNING } from '../../../../types';
import SoraBackground from './SoraBackground';
import SoraBackgroundSettingsCard from './SoraBackgroundSettingsCard';
import { defineVisualizerBackground } from '../definition';

// src/components/visualizer/backgrounds/sora/entry.tsx
// Registers the shader-based Sora starfield shell background.

export default defineVisualizerBackground({
    mode: 'sora',
    order: 50,
    labelKey: 'options.visualizerBackgroundModeSora',
    labelFallback: 'Sora',
    // 空：稀疏星点

    // No `song`: the stars draw the theme colours only, and blend to new ones in place (blendMs).
    // Blank mode never mounts the WebGL canvas: just a static black (night) / white (daylight) frame.
    // Static mode intentionally freezes the starfield, matching the shared background contract.
    render: ({ config, theme, isDaylight, paused, staticMode, blendMs, blendProgress }) => (
        <div className="absolute inset-0 z-0" style={{ backgroundColor: isDaylight ? '#ffffff' : '#000000' }}>
            {!config?.sora?.tuning?.blank && (
                <SoraBackground theme={theme} isDaylight={isDaylight} paused={paused || staticMode} blendMs={blendMs} blendProgress={blendProgress} />
            )}
        </div>
    ),
    renderSettingsPanel: ({ config, actions, t }) => (
        <SoraBackgroundSettingsCard
            t={t}
            tuning={config?.sora?.tuning ?? DEFAULT_SORA_BACKGROUND_TUNING}
            onTuningChange={actions?.sora?.onTuningChange}
        />
    ),

});
