// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';
import { DEFAULT_CADENZA_TUNING } from '../../../types';
import { defineVisualizer, type VisualizerSharedProps } from '../definition';
import CadenzaSettingsPanel from './CadenzaSettingsPanel';

const VisualizerCadenza = React.lazy(() => import('./VisualizerCadenza'));

// src/components/visualizer/cadenza/entry.tsx
// Registers Cadenza and keeps its font-scale adaptation local to the mode.
const renderCadenza = ({
    cadenzaTuning = DEFAULT_CADENZA_TUNING,
    lyricsFontScale = 1,
    ...props
}: VisualizerSharedProps) => (
    <VisualizerCadenza
        {...props}
        lyricsFontScale={lyricsFontScale}
        cadenzaTuning={{
            ...cadenzaTuning,
            fontScale: cadenzaTuning.fontScale * lyricsFontScale,
        }}
    />
);

export default defineVisualizer({
    mode: 'cadenza',
    order: 40,
    labelKey: 'ui.visualizerCadenze',
    labelFallback: 'Mindscape',
    previewSeed: 'cadenza',
    previewStartOffset: 0,
    // 心象：字符散落成云，焦点字被光圈套住

    render: renderCadenza,
    renderSettingsPanel: props => <CadenzaSettingsPanel {...props} />,
});
