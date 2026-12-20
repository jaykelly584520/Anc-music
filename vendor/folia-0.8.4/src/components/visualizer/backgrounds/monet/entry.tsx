// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { DEFAULT_MONET_BACKGROUND_TUNING, type MonetBackgroundSource, type MonetBackgroundTuning } from '../../../../types';
import { MonetBackgroundSettingsCard } from './MonetBackgroundSettingsCard';
import MonetBackgroundLayer, { resolveMonetSourceUrl } from './MonetBackgroundLayer';
import { defineVisualizerBackground } from '../definition';
import { getOriginalCoverUrl } from '../../../../utils/coverUrl';

// src/components/visualizer/backgrounds/monet/entry.tsx
// Registers the Monet image-treatment shell background.

// The picture fills the screen, so where the cover URL carries a size it is read back to the provider's
// original rather than kept at the backdrop's 1024 step, which some serve smaller than the screen. No
// cover stays no cover, so the uploaded image still stands in for it.
const fullCover = (coverUrl: string | null | undefined) => (coverUrl ? getOriginalCoverUrl(coverUrl) : coverUrl);

export default defineVisualizerBackground({
    mode: 'monet',
    order: 20,
    labelKey: 'options.visualizerBackgroundModeMonet',
    labelFallback: 'Monet',
    // 莫奈：整幅画面被一条斜线分成两种处理

    // The picture is made from the cover, or from the uploaded image where that comes first. The theme
    // colours change in place, with the picture's own crossfade.
    song: ({ config, coverUrl }) => [
        resolveMonetSourceUrl(fullCover(coverUrl), config?.customImage, config?.monet?.tuning ?? DEFAULT_MONET_BACKGROUND_TUNING),
    ],
    render: ({ config, coverUrl, theme, isDaylight, staticMode }) => (
        <MonetBackgroundLayer
            coverUrl={fullCover(coverUrl)}
            monetBackgroundImage={config?.customImage}
            theme={theme}
            isDaylight={isDaylight}
            tuning={config?.monet?.tuning}
            transparentBackground={config?.transparent}
            staticMode={staticMode}
        />
    ),
    renderSettingsPanel: ({
        config,
        actions,
        t,
        onSliderPointerDown,
        onSliderCommit,
    }) => (
        <MonetBackgroundSettingsCard
            t={t}
            tuning={config?.monet?.tuning ?? DEFAULT_MONET_BACKGROUND_TUNING}
            onTuningChange={actions?.monet?.onTuningChange}
            monetBackgroundImage={config?.customImage}
            onUploadMonetBackgroundImage={actions?.customImage?.onUpload}
            onClearMonetBackgroundImage={actions?.customImage?.onClear}
            isLoadingMonetBackgroundImage={actions?.customImage?.isLoading}
            onSliderPointerDown={onSliderPointerDown}
            onSliderCommit={onSliderCommit}
        />
    ),

});
