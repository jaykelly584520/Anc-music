// Anc, 2026-12-20. Resize the cover texture only on song, viewport or sampling changes.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useFirstFrameDrawn } from '../../styleTransition/firstFrame';
import { artworkFrame, paintArtwork, type Frame } from './ancFrame';

type Texture = { url: string; frame?: Frame };
interface ArtworkProps {
    url: string;
    fraction?: number;
    children: (url: string) => React.ReactNode;
    fallback: React.ReactNode;
}

const fill: React.CSSProperties = { position: 'absolute', inset: 0, width: '100%', height: '100%' };

// A remote CDN can allow display but not GPU texture uploads. Keep such covers visible
// without attempting to read their pixels, and let the lyric transition finish.
function PlainArtwork({ url, overlay, fit }: { url: string; overlay: React.ReactNode; fit: 'cover' | 'contain' }) {
    const drawn = useFirstFrameDrawn();
    useEffect(() => { drawn(); }, [drawn]);
    return <>
        <img alt="" src={url} style={{ ...fill, objectFit: fit }}
            onError={e => { e.currentTarget.hidden = true; }} />
        {overlay}
    </>;
}

// Parent keys this component by track art. A late load from the previous track cannot
// replace the current one. No animation loop and no retained library of full-size images.
export function AncArtwork({ url, fraction, children, fallback }: ArtworkProps) {
    const host = useRef<HTMLDivElement>(null);
    const [image, setImage] = useState<HTMLImageElement | null>(null);
    const [texture, setTexture] = useState<Texture | null>(null);
    const [failed, setFailed] = useState(false);
    const previous = useRef('');

    useLayoutEffect(() => {
        const art = new Image();
        let live = true;
        art.crossOrigin = 'anonymous';
        art.decoding = 'async';
        // Do not let a stalled cover block the next lyric transition. A late load still recovers.
        const timeout = window.setTimeout(() => { if (live) setFailed(true); }, 6500);
        art.onload = () => {
            window.clearTimeout(timeout);
            if (!live) return;
            if (art.naturalWidth && art.naturalHeight) {
                setFailed(false);
                setImage(art);
            }
            else setFailed(true);
        };
        art.onerror = () => {
            window.clearTimeout(timeout);
            if (live) setFailed(true);
        };
        art.src = url;
        return () => {
            live = false;
            window.clearTimeout(timeout);
            art.onload = art.onerror = null;
        };
    }, [url]);

    useLayoutEffect(() => {
        const node = host.current;
        // A switch to unframed art ends the previous composition. Reusing a
        // lens texture after an intervening "cover" mode briefly shrinks the
        // next effect, especially during multi-megapixel decodes.
        if (fraction === undefined) {
            previous.current = '';
            setTexture(null);
            return;
        }
        if (!node || !image) return;
        let generation = 0;
        let timer = 0;
        const update = () => {
            const frame = artworkFrame(node.clientWidth, node.clientHeight, image.naturalWidth, image.naturalHeight,
                window.devicePixelRatio || 1, fraction);
            if (!frame) return;
            const id = ++generation;
            window.clearTimeout(timer);
            const signature = [frame.w, frame.h, frame.iw, frame.ih].join('/');
            if (signature === previous.current) return;
            const compose = () => {
                try {
                    const canvas = paintArtwork(image, frame);
                    if (!canvas) return setFailed(true);
                    canvas.toBlob(blob => {
                        if (id !== generation) return;
                        if (!blob) return setFailed(true);
                        previous.current = signature;
                        setTexture({ url: URL.createObjectURL(blob), frame });
                        setFailed(false);
                    }, 'image/jpeg', .97);
                } catch {
                    setFailed(true);
                }
            };
            // Coalesce resize and slider events. Keep the last texture until its replacement is ready.
            timer = window.setTimeout(compose, previous.current ? 110 : 0);
        };
        const observer = new ResizeObserver(update);
        observer.observe(node);
        window.addEventListener('resize', update);
        update();
        return () => {
            generation++;
            window.clearTimeout(timer);
            observer.disconnect();
            window.removeEventListener('resize', update);
        };
    }, [image, fraction]);

    useEffect(() => () => {
        if (texture) URL.revokeObjectURL(texture.url);
    }, [texture]);

    const raw = fraction === undefined;
    const surface = raw && image ? url : raw ? null : texture?.url;
    const frame = raw ? null : texture?.frame;
    return <div ref={host} style={fill} data-framing={failed ? 'plain' : surface ? 'ready' : 'loading'}
        data-artwork-rect={frame ? [frame.x, frame.y, frame.iw, frame.ih, frame.w, frame.h].join(',') : undefined}>
        {failed ? <PlainArtwork url={url} overlay={fallback} fit={raw ? 'cover' : 'contain'} /> : surface ? children(surface) :
            image && <img alt="" src={url} style={{ ...fill, objectFit: 'contain' }} />}
    </div>;
}
