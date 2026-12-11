// The larpVIT mascot, drawn as SVG from the app's own parts (data/mascot.json): the same
// drawing code as the desktop app, so a face here is a face there.
"use strict";

const Mascot = {
  parts: null,
  FULL: [0, 0, 100, 100],
  BUST: [12, 6, 76, 76],

  load(url = "data/mascot.json") {
    this.ready ||= fetch(url).then((r) => r.json()).then((p) => (this.parts = p)).catch(() => null);
    return this.ready;
  },

  /** A new face that still looks put together; the rarer pieces come up less often. */
  shuffle() {
    const p = this.parts, P = p.parts, c = p.colors.length;
    const pick = (n) => Math.floor(Math.random() * n);
    const sometimes = (n, chance) => (Math.random() < chance ? pick(n) : 0);
    const outfitColor = pick(c);
    let bgColor = pick(c);
    if (bgColor === outfitColor) bgColor = (bgColor + 3) % c;
    return {
      head: pick(P.head.length), ears: sometimes(P.ears.length, 0.35), skin: pick(p.skins.length), eyes: pick(P.eyes.length), brows: pick(P.brows.length),
      mouth: pick(P.mouth.length), cheeks: pick(P.cheeks.length), hair: pick(P.hair.length), hairColor: pick(c), hat: sometimes(P.hat.length, 0.4),
      hatColor: pick(c), face: sometimes(P.face.length, 0.35), outfit: pick(P.outfit.length), outfitColor, outfit2Color: pick(c), bg: pick(P.bg.length),
      bgColor, bg2Color: pick(c), print: pick(p.prints.length), tilt: pick(11) - 5, grain: Math.random() < 0.5,
    };
  },

  hex(css) {
    const ctx = (this._ctx ||= document.createElement("canvas").getContext("2d"));
    ctx.fillStyle = "#000";
    ctx.fillStyle = css;
    return ctx.fillStyle;
  },
  rgb(hex) { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; },
  mix(hex, to, t) { const a = this.rgb(hex), b = this.rgb(to); return "#" + a.map((v, i) => Math.round(v + (b[i] - v) * t).toString(16).padStart(2, "0")).join(""); },

  palette(m, theme) {
    const p = this.parts;
    const pick = (i) => { const v = p.colors[i]?.[1] || "theme:text"; return this.hex(v.startsWith("theme:") ? theme[v.slice(6)] : v); };
    const shade = (c) => this.mix(c, "#000000", 0.16);
    const skin = this.hex(p.skins[m.skin]?.[1] || "#F1D9C0");
    const [r, g, b] = this.rgb(skin).map((v) => v / 255);
    const lin = (v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const lum = 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
    const hat = pick(m.hatColor), outfit = pick(m.outfitColor);
    return {
      skin, skinShade: shade(skin), ink: lum > 0.33 ? "#1C1C1F" : "#F7F4EE", paper: "#F7F4EE", a: this.hex(theme.a), b: this.hex(theme.b),
      hair: pick(m.hairColor), hat, hatShade: shade(hat), outfit, outfitShade: shade(outfit), outfit2: pick(m.outfit2Color), bg: pick(m.bgColor), bg2: pick(m.bg2Color),
    };
  },

  svg(m, { view = this.FULL, circle = false, theme } = {}) {
    if (!this.parts) return "";
    const P = this.parts.parts, pal = this.palette(m, theme);
    const id = "m" + (Mascot._n = (Mascot._n || 0) + 1);
    const layer = (l, over, clip) => {
      if (l.dots) {
        if (over) return "";
        let out = "", row = 0;
        for (let y = 3; y < 100; y += 5.2, row++) for (let x = row % 2 ? 6 : 3; x < 100; x += 6) out += `<circle cx="${x}" cy="${y.toFixed(1)}" r=".9"/>`;
        return `<g fill="${pal[l.dots]}" fill-opacity="${l.a ?? 1}">${out}</g>`;
      }
      const a = over ? 1 : l.a ?? 1;
      const cp = clip ? ` clip-path="url(#${clip})"` : "";
      if (l.fill) return `<path d="${l.d}" fill="${over || pal[l.fill]}" fill-opacity="${a}"${cp}/>`;
      if (l.stroke) return `<path d="${l.d}" fill="none" stroke="${over || pal[l.stroke]}" stroke-opacity="${a}" stroke-width="${l.w ?? 2.2}" stroke-linecap="round" stroke-linejoin="round"${cp}/>`;
      return "";
    };
    const hair = P.hair[m.hair], outfit = P.outfit[m.outfit];
    const base = outfit?.layers.find((l) => l.base);
    let defs = base ? `<clipPath id="${id}o"><path d="${base.d}"/></clipPath>` : "";
    const figure = (over) => [
      ...(hair?.back || []).map((l) => layer(l, over)),
      ...P.ears[m.ears].layers.map((l) => layer(l, over)),
      layer({ d: "M44 58h12v16h-12Z", fill: "skinShade" }, over),
      ...(outfit?.layers || []).map((l) => layer(l, over, l.clip ? `${id}o` : null)),
      ...P.head[m.head].layers.map((l) => layer(l, over)),
      ...(over ? [] : ["cheeks", "eyes", "brows", "mouth", "face"].flatMap((k) => P[k][m[k]].layers.map((l) => layer(l, null)))),
      ...(hair?.front || []).map((l) => layer(l, over)),
      ...P.hat[m.hat].layers.map((l) => layer(l, over)),
    ].join("");
    const riso = m.print === 2 || m.print === 3, cut = m.print === 1 || m.print === 3;
    let fig = "";
    if (riso) fig += `<g transform="translate(-2.2 1.4)" opacity=".75">${figure(pal.b)}</g>`;
    if (cut) fig += `<g transform="translate(1.6 2.2)" opacity=".24">${figure("#000000")}</g>`;
    fig += figure(null);
    let grain = "";
    if (m.grain) {
      let s = 7;
      const rnd = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
      for (let i = 0; i < 140; i++) grain += `<circle cx="${(rnd() * 100).toFixed(1)}" cy="${(rnd() * 100).toFixed(1)}" r="${(0.25 + rnd() * 0.35).toFixed(2)}"/>`;
      grain = `<g fill="${pal.ink}" fill-opacity=".13">${grain}</g>`;
    }
    const [vx, vy, vw, vh] = view;
    if (circle) defs += `<clipPath id="${id}c"><circle cx="${vx + vw / 2}" cy="${vy + vh / 2}" r="${vw / 2}"/></clipPath>`;
    const body = P.bg[m.bg].layers.map((l) => layer(l, null)).join("") + `<g transform="rotate(${m.tilt} 50 70)">${fig}</g>` + grain;
    return `<svg viewBox="${vx} ${vy} ${vw} ${vh}" width="100%" height="100%" aria-hidden="true"><defs>${defs}</defs>${circle ? `<g clip-path="url(#${id}c)">${body}</g>` : body}</svg>`;
  },
};
