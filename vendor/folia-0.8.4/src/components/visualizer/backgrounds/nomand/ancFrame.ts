// Anc, 2026-12-20. Coordinates refer to the texture *before* the Paper shader samples it.
export function artworkFrame(width: number, height: number, imageWidth: number, imageHeight: number,
                             pixelRatio: number, fraction: number) {
    if (![width, height, imageWidth, imageHeight, pixelRatio, fraction].every(n => Number.isFinite(n) && n > 0)) return null;
    const ratio = Math.min(pixelRatio, Math.sqrt(2560 * 1440 / (width * height)), 4096 / Math.max(width, height));
    const w = Math.max(1, Math.floor(width * ratio));
    const h = Math.max(1, Math.floor(height * ratio));
    const scale = Math.min(w / imageWidth, h / imageHeight) * Math.min(1, fraction);
    const iw = Math.max(1, Math.round(imageWidth * scale));
    const ih = Math.max(1, Math.round(imageHeight * scale));
    return { w, h, x: Math.floor((w - iw) / 2), y: Math.floor((h - ih) / 2), iw, ih };
}

export type Frame = NonNullable<ReturnType<typeof artworkFrame>>;

// Positive lens bulge compresses the sampled radius before the outer edge is reached.
// Guard the shortest axis as well as the shader's ordinary overscan.
export function visibleFraction(effect: string, overscan: number, bulge: number) {
    const edge = 1 / Math.max(1, overscan);
    if (effect === 'lens-distortion') {
        const angle = Math.min(1, Math.max(0, bulge)) * 1.4;
        const warped = angle > 0 ? Math.tan(edge * angle) / Math.tan(angle) : edge;
        return Math.min(edge, warped) * 0.955;
    }
    if (effect === 'paper-texture') return edge * 0.955;
    if (effect === 'fluted-glass') return 0.956;
    if (effect === 'ascii') return 0.965;
    return 0.99;
}

// Blur a tiny color field, never the actual sleeve. The shader sees one continuous
// texture, including its margins, so glass, dots and glyphs extend to the screen edges.
export function paintArtwork(image: HTMLImageElement, frame: Frame) {
    const { w, h, x, y, iw, ih } = frame;
    const full = document.createElement('canvas');
    full.width = w;
    full.height = h;
    const out = full.getContext('2d', { alpha: false });
    if (!out) return null;
    const colors = document.createElement('canvas');
    const downscale = Math.min(1, 220 / Math.max(w, h));
    colors.width = Math.max(1, Math.round(w * downscale));
    colors.height = Math.max(1, Math.round(h * downscale));
    const field = colors.getContext('2d', { alpha: false });
    if (!field) return null;
    const dx = colors.width / w;
    const dy = colors.height / h;
    // Stretch just the outer strips to continue the left/right or top/bottom palette.
    // A thick apron gives blur enough samples even in an ultrawide window.
    const radius = Math.max(2, Math.min(colors.width, colors.height) * 0.09);
    const pad = Math.ceil(radius * 3);
    const sw = image.naturalWidth;
    const sh = image.naturalHeight;
    const stripX = Math.max(1, sw * .16);
    const stripY = Math.max(1, sh * .16);
    const frameX = [0, stripX, sw - stripX, sw];
    const frameY = [0, stripY, sh - stripY, sh];
    const destX = [-pad, Math.round((x + iw * .16) * dx), Math.round((x + iw * .84) * dx), colors.width + pad];
    const destY = [-pad, Math.round((y + ih * .16) * dy), Math.round((y + ih * .84) * dy), colors.height + pad];
    const apron = document.createElement('canvas');
    apron.width = colors.width + pad * 2;
    apron.height = colors.height + pad * 2;
    const paint = apron.getContext('2d', { alpha: false });
    if (!paint) return null;
    paint.fillStyle = '#15161b';
    paint.fillRect(0, 0, apron.width, apron.height);
    for (let i = 0; i < 3; i++) {
        for (let j = 0; j < 3; j++) {
            paint.drawImage(image, frameX[i], frameY[j], frameX[i + 1] - frameX[i], frameY[j + 1] - frameY[j],
                destX[i] + pad, destY[j] + pad, destX[i + 1] - destX[i], destY[j + 1] - destY[j]);
        }
    }
    field.filter = 'blur(' + radius + 'px) saturate(90%) brightness(74%)';
    field.drawImage(apron, -pad, -pad);
    out.imageSmoothingQuality = 'high';
    out.drawImage(colors, 0, 0, w, h);
    out.drawImage(image, x, y, iw, ih);
    return full;
}
