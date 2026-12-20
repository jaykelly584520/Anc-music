// Anc-music, 2026-12-20: adapt stage integration to the local player. See NOTICE.md in the Folia source tree.
import React from 'react';

import { defineVisualizerBackground } from '../definition';

import CommonBackgroundSettingsCard from './CommonBackgroundSettingsCard';
import FluidBackground from './FluidBackground';
import GeometricBackground from './GeometricBackground';

// src/components/visualizer/backgrounds/common/entry.tsx
// Registers the built-in cover-color and geometric shell background.

export default defineVisualizerBackground({
    mode: 'common',
    order: 10,
    labelKey: 'options.visualizerBackgroundModeCommon',
    labelFallback: 'Common',
    // 通用：几何图形氛围层

    // The geometry is laid out from the seed, and the cover colour layer draws the cover. The theme
    // colours change in place: the base colour glides, as it did.
    song: ({ config, coverUrl, seed, staticMode }) => [
        staticMode ? null : seed ?? null,
        config?.common?.useCoverColorBg ? coverUrl ?? null : null,
    ],
    render: ({
        config,
        theme,
        coverUrl,
        audioPower,
        audioBands,
        seed,
        staticMode,
        paused,
    }) => {
        const common = config?.common;
        const useCoverColorBg = common?.useCoverColorBg ?? false;

        return (
            <>
                {/* Shown at once: turning the cover colours on or off is a change of `song`, played by the
                    background layer around it. */}
                {useCoverColorBg && (
                    <div className="absolute inset-0 z-0">
                        <FluidBackground coverUrl={coverUrl} theme={theme} />
                    </div>
                )}
                <div
                    className="absolute inset-0 z-0 transition-all duration-1000"
                    style={{
                        backgroundColor: theme.backgroundColor,
                        opacity: useCoverColorBg ? common?.opacity ?? 0.75 : 1,
                    }}
                />
                {!staticMode && (
                    <div className="absolute inset-0 z-0">
                        <GeometricBackground
                            theme={theme}
                            audioPower={audioPower}
                            audioBands={audioBands}
                            seed={seed}
                            hideShapes={common?.disableGeometricBackground ?? false}
                            disableVignette={common?.disableVignette ?? false}
                            paused={paused}
                        />
                    </div>
                )}
            </>
        );
    },
    renderSettingsPanel: props => <CommonBackgroundSettingsCard {...props} />,

});
