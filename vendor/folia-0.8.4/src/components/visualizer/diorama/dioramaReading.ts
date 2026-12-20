// Anc, 2026-12-20. Balance actual glyph advances, without changing any sung unit
// or its timing. Textures remain per-word, shared by the 3D glyph and both effects.
type Slot = { text: string; left: number; right: number; spaceBefore?: boolean }
type Row = { start: number; end: number; width: number }

export function dioramaRows(slots: readonly Slot[], em: number, aspect: number): Row[] {
    if (!slots.length) return [];
    const total = slots[slots.length - 1].right - slots[0].left;
    const span = Math.max(10, Math.min(20, aspect * 10.5)) * Math.max(em, 1);
    // Timing slices inside a word aren't break opportunities. Prefer literal spaces
    // over raster distances, which include kerning and letter spacing.
    const breaks: number[] = [];
    for (let i = 1; i < slots.length; i++) {
        const prev = slots[i - 1], next = slots[i];
        if (/^[，。！？、：；）》」』…,.!?:;%)\]”’]/u.test(next.text) || /[（《「『(\[“‘]$/u.test(prev.text)) continue;
        const spaced = next.spaceBefore ?? next.left - prev.right > em * .08;
        if (!spaced && /[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}\p{M}'’\-]$/u.test(prev.text)
            && /^[\p{Script=Latin}\p{Script=Greek}\p{Script=Cyrillic}\p{N}'’\-]/u.test(next.text)) continue;
        breaks.push(i);
    }
    const count = Math.min(breaks.length + 1, 4, Math.max(1, Math.ceil(total / span)));
    const rows: Row[] = [];
    let start = 0;
    for (let left = count; left > 0; --left) {
        const begin = slots[start].left;
        const ideal = (slots[slots.length - 1].right - begin) / left;
        let end = slots.length;
        if (left > 1) {
            let best = Infinity;
            for (let j = 0; j <= breaks.length - left + 1; j++) {
                const i = breaks[j];
                if (i <= start) continue;
                const prev = slots[i - 1], next = slots[i];
                const delta = Math.abs(prev.right - begin - ideal);
                const spaced = next.spaceBefore ?? next.left - prev.right > em * .08;
                const score = delta - (spaced || /[，。！？、：；,.!?:;]$/u.test(prev.text) ? em * .85 : 0);
                if (score < best) { best = score; end = i; }
            }
        }
        rows.push({ start, end, width: slots[end - 1].right - begin });
        start = end;
    }
    return rows;
}

// Limit extreme push-ins and pull-backs. The lens still moves, but at a cut
// an incoming lyric stays readable while the camera travels the intervening rail.
export function dioramaReadingScale(width: number, referenceWidth: number, distanceRatio: number,
                                   placement: number, font: number): number {
    if (!(width > 0 && referenceWidth > 0)) return 1;
    const ratio = Math.min(3, Math.max(.35, distanceRatio));
    const base = Math.min(1, referenceWidth * .70 / width);
    const scale = Math.min(1.18, Math.max(.91, placement)) * Math.min(1.5, Math.max(.58, font));
    const floor = Math.min(base, .5) * Math.min(1, font);
    const projected = Math.max(floor, base * scale / Math.pow(ratio, .4));
    return Math.min(referenceWidth * .76 / width, projected) * ratio;
}
