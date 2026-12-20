// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { DEFAULT_NOMAND_BACKGROUND_TUNING, type NomandBackgroundSource, type NomandBackgroundTuning } from '../../../../types';
import NomandBackgroundLayer, { resolveNomandSourceUrl } from './NomandBackgroundLayer';
import NomandBackgroundSettingsCard from './NomandBackgroundSettingsCard';

import { defineVisualizerBackground } from '../definition';
import { getOriginalCoverUrl } from '../../../../utils/coverUrl';

// src/components/visualizer/backgrounds/nomand/entry.tsx
// Registers the Paper image-effect shell background.

// The picture fills the screen, so where the cover URL carries a size it is read back to the provider's
// original rather than kept at the backdrop's 1024 step, which some serve smaller than the screen. No
// cover stays no cover, so the uploaded image still stands in for it.
const fullCover = (coverUrl: string | null | undefined) => (coverUrl ? getOriginalCoverUrl(coverUrl) : coverUrl);

export default defineVisualizerBackground({
    mode: 'nomand',
    order: 30,
    labelKey: 'options.visualizerBackgroundModeNomand',
    labelFallback: 'Nomand',
    // 漫游：像素块

    // The shader draws one image and cannot blend to another, so a new song's image comes as a new copy;
    // the copy on screen was already rebuilt for every new image (its elements are keyed by it).
    song: ({ config, coverUrl }) => [
        resolveNomandSourceUrl(fullCover(coverUrl), config?.customImage, { ...DEFAULT_NOMAND_BACKGROUND_TUNING, ...config?.nomand?.tuning }) ?? null,
    ],
    render: ({ config, coverUrl, theme, isDaylight, paused, staticMode }) => (
        <NomandBackgroundLayer
            coverUrl={fullCover(coverUrl)}
            monetBackgroundImage={config?.customImage}
            tuning={config?.nomand?.tuning}
            theme={theme}
            isDaylight={isDaylight}
            paused={paused}
            staticMode={staticMode}
        />
    ),
    renderSettingsPanel: ({ config, actions, ...props }) => (
        <NomandBackgroundSettingsCard
            {...props}
            tuning={config?.nomand?.tuning ?? DEFAULT_NOMAND_BACKGROUND_TUNING}
            onTuningChange={actions?.nomand?.onTuningChange}
            monetBackgroundImage={config?.customImage}
            onUploadMonetBackgroundImage={actions?.customImage?.onUpload}
            onClearMonetBackgroundImage={actions?.customImage?.onClear}
            isLoadingMonetBackgroundImage={actions?.customImage?.isLoading}
        />
    ),

});
