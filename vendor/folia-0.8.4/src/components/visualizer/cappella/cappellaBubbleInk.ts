// Anc-music, 2026-12-20: keep both sides of the conversation readable as artwork changes.
import { colorWithAlpha, parseColorChannels } from '../../../utils/colorMix';
import { getContrastRatio, getRelativeLuminance } from '../../../utils/themeColorMath';

export const bubbleInk = (fill: string, preferred: string) => {
    // An opaque bubble keeps the animated cover from changing contrast under a line.
    const backgroundColor = parseColorChannels(fill) ? colorWithAlpha(fill, 1) : '#202633';
    const lightText = getRelativeLuminance(backgroundColor) < 0.179;
    const neutral = lightText ? '#f8f9fc' : '#10131a';
    const fallback = lightText ? '#ffffff' : '#000000';
    const ink = parseColorChannels(preferred) ? colorWithAlpha(preferred, 1) : neutral;
    const textColor = [ink, neutral].find(candidate => getContrastRatio(candidate, backgroundColor) >= 4.5) ?? fallback;
    // Brighten the fill behind dark text, or deepen it behind light text.
    const darkSweep = getRelativeLuminance(textColor) > getRelativeLuminance(backgroundColor);
    return { backgroundColor, textColor, darkSweep };
};
