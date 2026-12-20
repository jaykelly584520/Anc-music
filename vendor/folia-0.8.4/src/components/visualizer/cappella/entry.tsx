// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';
import { CappellaSettingsPanel } from '../settingsPanels';

const VisualizerCappella = React.lazy(() => import('./VisualizerCappella'));

// src/components/visualizer/cappella/entry.tsx
// Registers the Cappella chat visualizer mode.

export default defineVisualizer({
    mode: 'cappella',
    order: 110,
    labelKey: 'ui.visualizerCappella',
    labelFallback: 'Cappella',
    previewSeed: 'cappella',
    previewStartOffset: 0,
    // 群唱：左右交替的对话气泡

    render: props => <VisualizerCappella {...props} />,
    renderSettingsPanel: props => <CappellaSettingsPanel {...props} />,

});
