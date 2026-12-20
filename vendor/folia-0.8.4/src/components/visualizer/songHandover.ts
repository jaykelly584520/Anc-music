// Anc-music, 2026-12-20: refine lyric legibility and layout. See NOTICE.md.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { MotionValue } from 'framer-motion';
import type { Line } from '../../types';

// src/components/visualizer/songHandover.ts
// Keep expensive scenes stable while the score is unchanged. A new track,
// changed timings or newly available words replace the old scene promptly.

/** Stable identity, so committing "no words" never looks like a content change. */
const EMPTY_COMMITTED_LINES: Line[] = [];

/** 2 seconds of confirmed playback with still no lyrics reads as lyric-less, not still-loading. */
export const DEFAULT_INSTRUMENTAL_COMMIT_SECONDS = 2;
/** Wall-clock cap (ms) so the gate can never hang when playback time never advances. */
export const DEFAULT_READY_GRACE_MS = 8000;

/**
 * The host hands us an immutable score. Include all lyric lines and time tags
 * so a late word-level upgrade or a saved offset can replace the same text.
 * Derive this once per score, never once per animation frame.
 */
export const getLyricsSignature = (lines: Line[]): string => lines.length === 0 ? '' :
    JSON.stringify(lines.map(line => [
        line.startTime, line.endTime, line.fullText, line.translation, line.isChorus,
        line.words, line.wordSegments, line.autoWordSegments,
    ]));

export interface VisualizerSongCommit {
    seed: string | number | undefined;
    lines: Line[];
    /** Committed with no words after playback confirmed it: the ♪ / procedural path. */
    isInstrumental: boolean;
}

export interface SongCommitInput {
    seed: string | number | undefined;
    committedSeed: string | number | undefined;
    lyricsSignature: string;
    committedSignature: string;
    isCommittedInstrumental: boolean;
}

export type SongCommitDecision =
    /** Take the incoming song now. */
    | { action: 'commit'; isInstrumental: boolean }
    /** Keep the committed song up and watch playback to see which kind of silence this is. */
    | { action: 'watch' }
    /** Nothing to decide. */
    | { action: 'idle' };

/**
 * The whole gate, as a pure decision. Kept separate from the hook so it can be tested without
 * a DOM: the effect below only wires this to rAF and React state.
 */
export const decideSongCommit = ({
    seed,
    committedSeed,
    lyricsSignature,
    committedSignature,
    isCommittedInstrumental,
}: SongCommitInput): SongCommitDecision => {
    // Anc-music clears the previous words synchronously when adopting a track.
    // A new recording may use exactly the same text, or even the same time tags.
    if (seed !== committedSeed || lyricsSignature !== committedSignature) {
        return { action: 'commit', isInstrumental: false };
    }
    return lyricsSignature === '' && !isCommittedInstrumental ? { action: 'watch' } : { action: 'idle' };
};

export interface InstrumentalWatchState {
    /** The new song's playback was seen near its start, so the clock really did reset. */
    sawPlaybackReset: boolean;
    playbackTime: number;
    elapsedMs: number;
}

export interface InstrumentalWatchLimits {
    instrumentalCommitSeconds: number;
    readyGraceMs: number;
}

/**
 * Tied to PLAYBACK, not wall clock: a song that is merely loading has not advanced yet and
 * keeps waiting for its words, while one that has genuinely played this far without any is
 * treated as instrumental. `readyGraceMs` is the escape hatch for a song that never starts.
 */
export const isInstrumentalConfirmed = (
    { sawPlaybackReset, playbackTime, elapsedMs }: InstrumentalWatchState,
    { instrumentalCommitSeconds, readyGraceMs }: InstrumentalWatchLimits,
): boolean => (
    (sawPlaybackReset && playbackTime >= instrumentalCommitSeconds)
    || elapsedMs >= readyGraceMs
);

export interface UseVisualizerSongCommitOptions {
    seed: string | number | undefined;
    lines: Line[];
    currentTime: MotionValue<number>;
    instrumentalCommitSeconds?: number;
    readyGraceMs?: number;
}

/**
 * Coalesce empty lyric updates while the player determines whether music is
 * instrumental. A pending download must never keep the previous song's text.
 */
export const useVisualizerSongCommit = ({
    seed,
    lines,
    currentTime,
    instrumentalCommitSeconds = DEFAULT_INSTRUMENTAL_COMMIT_SECONDS,
    readyGraceMs = DEFAULT_READY_GRACE_MS,
}: UseVisualizerSongCommitOptions): VisualizerSongCommit => {
    const [committed, setCommitted] = useState<VisualizerSongCommit>(
        () => ({ seed, lines, isInstrumental: false }),
    );
    // Behind a ref so the effect can read the newest lines WITHOUT depending on the array
    // identity - see getLyricsSignature on why that dependency would break the gate.
    const linesRef = useRef(lines);
    linesRef.current = lines;

    const lyricsSignature = useMemo(() => getLyricsSignature(lines), [lines]);
    const committedSignature = useMemo(() => getLyricsSignature(committed.lines), [committed.lines]);
    const committedSeed = committed.seed;
    const isCommittedInstrumental = committed.isInstrumental;

    useEffect(() => {
        const decision = decideSongCommit({
            seed,
            committedSeed,
            lyricsSignature,
            committedSignature,
            isCommittedInstrumental,
        });

        if (decision.action === 'idle') {
            return undefined;
        }
        if (decision.action === 'commit') {
            setCommitted({ seed, lines: linesRef.current, isInstrumental: decision.isInstrumental });
            return undefined;
        }

        let raf = 0;
        let sawPlaybackReset = false;
        const startWall = performance.now();
        const watch = () => {
            const playbackTime = currentTime.get();
            if (!sawPlaybackReset && playbackTime < 1) sawPlaybackReset = true;
            const settled = isInstrumentalConfirmed(
                { sawPlaybackReset, playbackTime, elapsedMs: performance.now() - startWall },
                { instrumentalCommitSeconds, readyGraceMs },
            );
            if (settled) {
                // The current track is still empty after the grace period.
                setCommitted({ seed, lines: EMPTY_COMMITTED_LINES, isInstrumental: true });
                return;
            }
            raf = requestAnimationFrame(watch);
        };
        raf = requestAnimationFrame(watch);
        return () => cancelAnimationFrame(raf);
    }, [
        committedSeed,
        committedSignature,
        currentTime,
        instrumentalCommitSeconds,
        isCommittedInstrumental,
        lyricsSignature,
        readyGraceMs,
        seed,
    ]);

    return committed;
};
