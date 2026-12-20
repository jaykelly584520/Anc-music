// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { defineVisualizer, type VisualizerQuickControlsProps } from '../definition';
import { FumeSettingsPanel } from '../settingsPanels';
import { fumeBackgroundConfig } from './backgroundConfig';

const VisualizerFume = React.lazy(() => import('./VisualizerFume'));

// src/components/visualizer/fume/entry.tsx
// Registers Fume and its preview tuning panel.

export default defineVisualizer({
    mode: 'fume',
    order: 60,
    labelKey: 'ui.visualizerFume',
    labelFallback: 'Fume',
    previewSeed: 'fume',
    previewStartOffset: 18.4,
    // 浮名：主歌词超出画面边界，背后叠着淡化的上下文

    background: fumeBackgroundConfig,
    render: props => <VisualizerFume {...props} />,
    renderSettingsPanel: props => <FumeSettingsPanel {...props} />,

});
