// Anc-music, 2026-12-20: match independent DOM glyphs and project their spacing with the focus zoom.
import { measureNaturalWidth, prepareWithSegments } from '@chenglou/pretext';
import { isCJKChar } from './claddaghTimeline';
import { rememberBounded } from '../../../utils/textMeasureCache';

// src/components/visualizer/claddagh/claddaghLayout.ts
// 环形排布的常量与字距测量：pretext 实测字素中心、按 key 缓存的间距、可读角度归一化。

const CLADDAGH_MAX_ARC_SPAN = 4.25;
export const CLADDAGH_LETTER_SPACING_EM = 0.04;
const CLADDAGH_BASE_TRACKING_EM = 0.18;
export const CLADDAGH_BACK_FOLLOW_RATIO = 0.28;
export const CLADDAGH_BACK_ORBIT_FOLLOW_RATIO = 0.52;
export const CLADDAGH_NEXT_LINE_ENTRY_LEAD_SECONDS = 0.34;
const CLADDAGH_SPACING_CACHE_LIMIT = 240;
const claddaghSpacingCache = new Map<string, number[]>();

const getFallbackGraphemeWidth = (char: string, fontPx: number): number => {
    if (/^\s+$/.test(char)) return fontPx * 0.36;
    if (isCJKChar(char)) return fontPx;
    return fontPx * 0.62;
};

// Keeps tangent-based character rotation readable instead of allowing upside-down glyphs.
export const normalizeReadableAngle = (degrees: number): number => {
    let normalized = degrees;
    while (normalized > 90) normalized -= 180;
    while (normalized < -90) normalized += 180;
    return normalized;
};

const measureCladdaghTextWidth = (text: string, fontSpec: string, fontPx: number, fallbackWidth: number): number => {
    if (!text) return 0;
    const prepared = prepareWithSegments(text, fontSpec, {
        whiteSpace: 'pre-wrap',
        letterSpacing: fontPx * CLADDAGH_LETTER_SPACING_EM,
    });
    const measuredWidth = measureNaturalWidth(prepared);
    return Number.isFinite(measuredWidth) && measuredWidth > 0 ? measuredWidth : fallbackWidth;
};

// Each ring glyph has its own span, so no kerning or ligature can cross its boundaries.
const measureCladdaghGraphemeOffsets = (graphemes: string[], fontSpec: string, fontPx: number, letterSpacingOffsetPx: number = 0): number[] => {
    const text = graphemes.join('');
    const cacheKey = `${fontPx}|${fontSpec}|${CLADDAGH_BASE_TRACKING_EM}|${letterSpacingOffsetPx}|${text}`;
    const cached = claddaghSpacingCache.get(cacheKey);
    if (cached) return cached;

    const widths = new Map<string, number>();
    const offsets = [0];
    for (const char of graphemes) {
        let width = widths.get(char);
        if (width == null) {
            const fallback = getFallbackGraphemeWidth(char, fontPx);
            width = /^\s+$/.test(char) ? fallback : measureCladdaghTextWidth(char, fontSpec, fontPx, fallback);
            widths.set(char, width);
        }
        const baseTracking = isCJKChar(char) ? CLADDAGH_BASE_TRACKING_EM : 0.115;
        const tracking = Math.max(fontPx * 0.09, fontPx * baseTracking + letterSpacingOffsetPx);
        offsets.push(offsets[offsets.length - 1]! + width + tracking);
    }
    return rememberBounded(claddaghSpacingCache, cacheKey, offsets, CLADDAGH_SPACING_CACHE_LIMIT);
};

export const buildMeasuredSpacingInfo = <T extends { char: string; }>(
    items: T[],
    fontSpec: string,
    fontPx: number,
    radiusPx: number,
    spacingScale = 1,
    letterSpacingOffsetPx = 0
) => {
    if (items.length === 0) return [];
    const graphemes = items.map(item => item.char);
    const offsets = measureCladdaghGraphemeOffsets(graphemes, fontSpec, fontPx, letterSpacingOffsetPx);
    const safeSpacingScale = Number.isFinite(spacingScale) ? Math.max(1, spacingScale) : 1;
    const totalWidth = (offsets[offsets.length - 1] ?? 0) * safeSpacingScale;
    const safeRadius = Math.max(radiusPx, fontPx * 2, 1);
    const totalSpan = totalWidth / safeRadius;
    const scaleFactor = totalSpan > CLADDAGH_MAX_ARC_SPAN ? CLADDAGH_MAX_ARC_SPAN / totalSpan : 1.0;

    return items.map((item, index) => {
        const centerPx = ((offsets[index] ?? 0) + (offsets[index + 1] ?? offsets[index] ?? 0)) / 2 * safeSpacingScale;
        const startAngle = centerPx / safeRadius;
        return {
            ...item,
            startAngle,
            nominalAngle: (startAngle - totalSpan / 2) * scaleFactor,
            scaleFactor,
        };
    });
};

/** Project the ring in units of radius. The focus displacement is the integral
 * of the zoom curve, so neighbours move apart as the sung glyph grows. At a
 * turn the projected advance tends to zero; fade it before it doubles back. */
export const projectCladdaghGlyph = (angle: number, cos: number, zoom: number) => {
    const edge = Math.min(1, Math.max(0, (Math.abs(cos) - 0.18) / 0.4));
    const fade = edge * edge * (3 - 2 * edge);
    const sin = Math.sin(angle);
    if (cos <= 0) {
        return { x: sin * 0.50, slope: cos * 0.50, scale: -cos * 0.28, fade };
    }
    const span = 0.48;
    const remaining = Math.max(0, 1 - Math.abs(angle) / span);
    const lens = zoom * span / 2.8 * (1 - Math.pow(remaining, 2.8));
    // Flatten the tips of the ellipse. Scale follows the derivative of the
    // projected advance so even a bright rear glyph cannot pile up at a turn.
    const curve = 0.19 * sin * sin;
    const arcSlope = cos * (1 - 3 * curve);
    const focusSlope = zoom * Math.pow(remaining, 1.8);
    return {
        x: sin * (1 - curve) + Math.sign(angle) * lens,
        slope: arcSlope + focusSlope,
        scale: 1.025 * arcSlope + 0.94 * focusSlope,
        fade,
    };
};
