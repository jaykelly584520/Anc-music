// mods/sample-aurora-visualizer/client.mjs
// Folium sample: a lyric animation registered from the client entry. Plain ESM
// the renderer imports over folia-mod:// — no React, no bundler.
//
// The mount contract in one file:
//   - `ctx.lines` / `ctx.song` are fixed for one mount (the host remounts on a
//     new song), so the DOM is built once per song, not per line;
//   - the current line comes from `ctx.getLineIndex()`, read every frame;
//   - continuous time arrives via `ctx.currentTime.on('change')`, never React state;
//   - `ctx.subscribe` covers changes that happen while time stands still
//     (paused + theme switch), so the frame is repainted then too;
//   - lines and the theme have the same shape builtin modes get (Folium 1.3),
//     and fonts resolve through `folium.theme` exactly as they do, with the
//     user's lyric size from `ctx.getDisplay().lyricsFontScale`.

const paintSpans = (spans, timeSec, settings) => {
  const { hueStart = 136, hueWidth = 172, aura = .38, bounce = .07, reverseHue = false } = settings;
  spans.forEach(unit => {
    const { el, start, end, pos } = unit;
    const t = (timeSec - start) / Math.max(0.001, end - start);
    const clamped = Math.min(1, Math.max(0, t));
    if (unit.last === clamped && unit.settings === settings) return;
    unit.settings = settings;
    unit.last = clamped;
    // 固定感知亮度，避免蓝紫段彩度一高，亮度突然掉到背景以下。
    const hue = Math.round(hueStart + (reverseHue ? 1 - pos : pos) * hueWidth + clamped * 8);
    el.style.color = clamped <= 0
      ? `oklch(78% .084 ${hue})`
      : `oklch(${86 + clamped * 5}% .12 ${hue})`;
    el.style.textShadow = clamped > 0 && clamped < 1
      ? `0 0 .29em oklch(80% .12 ${hue} / ${aura})`
      : 'none';
    el.style.transform = `translateY(${-Math.sin(Math.PI * clamped) * bounce}em)`;
  });
};

// Per-char timing from the line's words when present, else evenly spread.
const segments = new Intl.Segmenter(undefined, { granularity: 'grapheme' });
const glyphsOf = text => Array.from(segments.segment(text), part => part.segment);
const buildCharTimings = (line) => {
  const timings = [];
  if (line.words.length > 0) {
    line.words.forEach((word) => {
      const chars = glyphsOf(word.text);
      const duration = Math.max(0.001, word.endTime - word.startTime);
      chars.forEach((char, index) => {
        timings.push({
          char,
          start: word.startTime + (duration * index) / chars.length,
          end: word.startTime + (duration * (index + 1)) / chars.length,
        });
      });
    });
    return timings;
  }
  const chars = glyphsOf(line.fullText);
  const duration = Math.max(0.001, line.endTime - line.startTime);
  return chars.map((char, index) => ({
    char,
    start: line.startTime + (duration * index) / chars.length,
    end: line.startTime + (duration * (index + 1)) / chars.length,
  }));
};


const mountAurora = (folium, container, ctx) => {
  const shell = document.createElement('div');
  shell.style.cssText = [
    'position:absolute', 'inset:0',
    'display:flex', 'align-items:center', 'justify-content:center',
    'padding:0 8%', 'box-sizing:border-box', 'overflow:hidden',
  ].join(';');
  const lineBox = document.createElement('div');
  lineBox.style.cssText = 'max-width:100%;min-width:0;text-align:center;text-wrap:balance;line-height:1.52;letter-spacing:0.05em;';
  shell.appendChild(lineBox);
  container.appendChild(shell);

  const applyTheme = () => {
    const theme = ctx.getTheme();
    lineBox.style.fontFamily = folium.theme.resolveFontStack(theme);
    lineBox.style.fontWeight = String(folium.theme.resolveFontWeight(theme, 500));
    const scale = Math.max(.56, Math.min(1.48, ctx.getDisplay().lyricsFontScale));
    lineBox.style.fontSize = `clamp(18px, calc(min(4.25vw, 7vh) * ${scale}), 68px)`;
  };

  let spans = [];
  let renderedIndex = -2;
  const renderLine = (index) => {
    renderedIndex = index;
    lineBox.replaceChildren();
    spans = [];
    const line = index >= 0 ? ctx.lines[index] : null;
    if (!line) return;
    const timings = buildCharTimings(line);
    const total = Math.max(1, timings.length);
    let word;
    timings.forEach(({ char, start, end }, index) => {
      const span = document.createElement('span');
      span.textContent = char;
      span.style.cssText = 'display:inline-block;white-space:pre;transition:none;';
      if (/^[，。！？、：；…）】》”’.,!?;:]$/u.test(char) && lineBox.lastElementChild) {
        const pair = document.createElement('span');
        pair.style.whiteSpace = 'nowrap';
        pair.append(lineBox.lastElementChild, span);
        lineBox.appendChild(pair);
        word = null;
      } else if (/^[\p{Script=Latin}\p{N}’'-]/u.test(char)) {
        if (!word || word.childElementCount >= 14) {
          word = document.createElement('span');
          word.style.whiteSpace = 'nowrap';
          lineBox.appendChild(word);
        }
        word.appendChild(span);
      } else {
        word = null;
        lineBox.appendChild(span);
      }
      spans.push({ el: span, start, end, pos: index / (total - 1 || 1) });
    });
  };

  const paint = (timeSec) => {
    const index = ctx.staticMode && ctx.staticLineIndex !== null ? ctx.staticLineIndex : ctx.getLineIndex();
    if (index !== renderedIndex) renderLine(index);
    paintSpans(spans, timeSec, ctx.getSettings());
  };

  applyTheme();
  paint(ctx.currentTime.get());
  const offTime = ctx.currentTime.on('change', paint);
  const offChanges = ctx.subscribe(() => {
    applyTheme();
    paint(ctx.currentTime.get());
  });

  return () => {
    offTime();
    offChanges();
    shell.remove();
    spans = [];
  };
};

export default function activate(folium) {
  folium.registries.visualizers.register({
    id: 'aurora-text',
    label: { 'zh-CN': '虹光', en: 'Aurora' },
    order: 420,
    mount: (container, ctx) => mountAurora(folium, container, ctx),
  });
}
