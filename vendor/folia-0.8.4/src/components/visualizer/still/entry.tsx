// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';
import { defineVisualizer } from '../definition';

const VisualizerStill = React.lazy(() => import('./VisualizerStill'));

// src/components/visualizer/still/entry.tsx
// Registers the static low-resource visualizer mode.
export default defineVisualizer({
    mode: 'still',
    order: 130,
    labelKey: 'ui.visualizerStill',
    labelFallback: 'Still',
    previewSeed: 'still',
    previewStartOffset: 0,
    // 静止：三行静态歌词

    // No background, as VisualizerStill's own shell has none.
    background: false,
    render: props => <VisualizerStill {...props} />,
});
