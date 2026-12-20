// Anc-music, 2026-12-20. Both the word and its parent row must read the clock
// on mount. A paused playhead will not emit a change to reveal either one.
import { useCallback, useSyncExternalStore } from 'react';
import type { MotionValue } from 'framer-motion';

export function useLyricPhase(clock: MotionValue<number>, start: number, end: number) {
    const subscribe = useCallback((notify: () => void) => clock.on('change', notify), [clock]);
    return useSyncExternalStore(subscribe, () => {
        const t = clock.get();
        return t > end ? 'passed' as const : t >= start ? 'active' as const : 'waiting' as const;
    });
}
