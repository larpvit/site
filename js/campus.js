// The campus in 2.5D on a canvas: the same data and drawing as the app's map (OpenStreetMap
// data and Jeman's campus map), cut down for a page. It turns slowly on its own until you
// take it: drag to turn and tilt, pinch or Ctrl + scroll to zoom.
"use strict";

const Campus = (() => {
  const TOWERS = /\b(SJT|Silver Jubilee|Technology Tower|TT|SMV|Visvesvaraya|GDN|Naidu|MGB|Mahatma Gandhi|CDMM)\b/i;
  const HALLS = /\b[A-Z] Block\b|Hostel/i;

  function inRing(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function ringArea(r) {
    let a = 0;
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) a += (r[j][0] + r[i][0]) * (r[j][1] - r[i][1]);
    return Math.abs(a / 2);
  }
  function guessStoreys(name, cat, inside, area) {
    const cats = new Set([cat, ...inside.map((p) => p.cat)]);
    if (TOWERS.test([name, ...inside.map((p) => p.name)].join(" "))) return 8;
    if (cats.has("hostel") || HALLS.test(name)) return area > 600 ? 10 : 6;
    if (cats.has("academic") || cats.has("lecture")) return area > 1500 ? 6 : 4;
    if (["canteen", "shop", "atm", "laundry"].some((c) => cats.has(c))) return area > 800 ? 2 : 1;
    return area > 3000 ? 4 : area > 1200 ? 3 : area > 300 ? 2 : 1;
  }

  function build(campus, geo) {
    const [lon0, lat0] = campus.meta.center;
    const kx = 111320 * Math.cos((lat0 * Math.PI) / 180), ky = 110574;
    const X = (lon) => (lon - lon0) * kx, Y = (lat) => (lat - lat0) * ky;
    const shape = (ring) => ring.map(([a, b]) => [X(a), Y(b)]);
    const polys = (layer) => (geo[layer]?.features || []).flatMap((f) => (f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.type === "MultiPolygon" ? f.geometry.coordinates : []).map((rings) => ({ rings: rings.map(shape), props: f.properties || {} })));
    const lines = (layer) => (geo[layer]?.features || []).flatMap((f) => (f.geometry.type === "LineString" ? [f.geometry.coordinates] : f.geometry.type === "MultiLineString" ? f.geometry.coordinates : []).map((l) => ({ line: shape(l), props: f.properties || {} })));
    const seen = new Set();
    const spots = [...campus.pois, ...(campus.places?.items || [])].filter((p) => p.lat != null && p.lon != null && p.name && !seen.has(p.id) && seen.add(p.id)).map((p) => ({ name: p.name, cat: p.cat, x: X(p.lon), y: Y(p.lat) }));
    const blocks = (campus.prp?.blocks || []).map((b) => ({ ...b, shape: shape(b.ring) }));
    const storeys = (b) => {
      if (b.props.construction) return 1;
      if (b.props.levels > 0) return b.props.levels;
      const ring = b.rings[0];
      return guessStoreys(b.props.name || "", b.props.cat || "", spots.filter((p) => inRing(ring, p.x, p.y)), ringArea(ring));
    };
    const solids = [
      ...polys("buildings").filter((b) => b.rings[0].length && !(blocks.length && b.props.cat === "prp")).map((b) => ({ shape: b.rings[0], holes: b.rings.slice(1), name: b.props.name || "", cat: b.props.cat, height: storeys(b) * 3.3 })),
      ...blocks.map((b) => ({ shape: b.shape, holes: [], name: b.name || "", cat: "prp", height: Math.max(1, b.floors?.length || 0) * 3.3 })),
    ];
    for (const s of solids) {
      const n = s.shape.length;
      s.cx = s.shape.reduce((t, p) => t + p[0], 0) / n;
      s.cy = s.shape.reduce((t, p) => t + p[1], 0) / n;
      s.area = ringArea(s.shape);
    }
    const green = polys("green");
    const trees = [];
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const g of green) {
      const kind = g.props.kind;
      if (kind !== "wood" && kind !== "scrub" && kind !== "forest") continue;
      const ring = g.rings[0];
      const step = kind === "scrub" ? 12 : 7.5;
      const xs = ring.map((p) => p[0]), ys = ring.map((p) => p[1]);
      for (let y = Math.min(...ys); y < Math.max(...ys); y += step) for (let x = Math.min(...xs); x < Math.max(...xs); x += step) {
        const tx = x + (rnd() - 0.5) * step * 0.8, ty = y + (rnd() - 0.5) * step * 0.8;
        if (!inRing(ring, tx, ty) || solids.some((b) => Math.abs(b.cx - tx) < 80 && Math.abs(b.cy - ty) < 80 && inRing(b.shape, tx, ty))) continue;
        trees.push([tx, ty, kind === "scrub" ? 1.9 + rnd() * 1.2 : 2.8 + rnd() * 1.8]);
      }
    }
    const all = solids.flatMap((s) => s.shape);
    return {
      solids, trees, green, spots,
      water: polys("water"), boundary: polys("boundary"), roads: lines("roads"), paths: lines("paths"), walls: lines("wall"), rail: lines("rail"),
      bounds: { minX: Math.min(...all.map((p) => p[0])), maxX: Math.max(...all.map((p) => p[0])), minY: Math.min(...all.map((p) => p[1])), maxY: Math.max(...all.map((p) => p[1])) },
      spotCount: spots.length,
    };
  }

  const C = {
    outside: "#0B0C0E", land: "#15171A", grass: "#1A2A1D", wood: "#14231A", water: "#123039", shore: "#2C5C68", road: "#2B2D32", casing: "#08090A",
    footway: "#6B5547", railInk: "#4A4A4D", roof: "#2D2F34", roofClass: "#36383E", paint: "#3A352C", wallLit: "#3B3D43", wallShade: "#1C1D21",
    windowInk: "#F0C674", edge: "#4C4E55", crown: "#2A4628", crownLit: "#3B5F35", shadow: "rgba(0,0,0,.5)", ink: "#ECEAE4",
  };

  function mount(canvas, map, opts = {}) {
    const ctx = canvas.getContext("2d");
    let w = 1, h = 1, ratio = 1;
    const cam = { x: 0, y: 0, scale: 0.4, rot: -0.5, tilt: 1 };
    let running = false, visible = false, raf = 0, last = 0;
    let orbit = 1; // 1 = turning on its own, 0 = held
    let idleAt = 0;
    let flight = null;
    let picked = null;
    const accent = () => getComputedStyle(document.documentElement).getPropertyValue("--red").trim() || "#d44a3f";

    const sq = () => 1 - 0.4 * cam.tilt, lift = () => 0.85 * cam.tilt;
    const px = (x, y) => { const dx = x - cam.x, dy = y - cam.y; return w / 2 + (dx * Math.cos(cam.rot) - dy * Math.sin(cam.rot)) * cam.scale; };
    const py = (x, y, z = 0) => { const dx = x - cam.x, dy = y - cam.y; return h / 2 - ((dx * Math.sin(cam.rot) + dy * Math.cos(cam.rot)) * sq() + z * lift()) * cam.scale; };
    const ground = (sx, sy) => {
      const rx = (sx - w / 2) / cam.scale, ry = (h / 2 - sy) / (cam.scale * sq());
      return [cam.x + rx * Math.cos(cam.rot) + ry * Math.sin(cam.rot), cam.y - rx * Math.sin(cam.rot) + ry * Math.cos(cam.rot)];
    };
    const B = map.bounds;
    const fitScale = () => Math.min(w / (B.maxX - B.minX), h / ((B.maxY - B.minY) * sq())) * (w < 700 ? 1.9 : 1.05);
    const clampScale = (v) => Math.min(6, Math.max(fitScale() * 0.6, v));
    const home = () => ({ x: (B.minX + B.maxX) / 2, y: (B.minY + B.maxY) / 2 - 40, scale: fitScale() });

    const screens = new Map();
    const dots = (color, cell = 4, r = 0.8) => {
      const k = color + cell;
      if (!screens.has(k)) {
        const t = document.createElement("canvas");
        t.width = t.height = cell * 2;
        const x = t.getContext("2d");
        x.fillStyle = color;
        for (const [a, b] of [[0.5, 0.5], [1.5, 1.5]]) { x.beginPath(); x.arc(a * cell, b * cell, r, 0, 7); x.fill(); }
        screens.set(k, ctx.createPattern(t, "repeat"));
      }
      return screens.get(k);
    };
    const mix = (a, b, t) => {
      const p = (hx) => [1, 3, 5].map((i) => parseInt(hx.slice(i, i + 2), 16));
      const [x, y] = [p(a), p(b)];
      return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`;
    };
    const path = (ring, z = 0) => ring.forEach((p, i) => (i ? ctx.lineTo(px(p[0], p[1]), py(p[0], p[1], z)) : ctx.moveTo(px(p[0], p[1]), py(p[0], p[1], z))));

    function resize() {
      const r = canvas.getBoundingClientRect();
      ratio = Math.min(devicePixelRatio || 1, r.width < 700 ? 1.5 : 2);
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      if (!flight && orbit) Object.assign(cam, home());
      draw();
    }

    function draw() {
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.fillStyle = C.outside;
      ctx.fillRect(0, 0, w, h);
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      const fill = (list, color) => { ctx.fillStyle = color; ctx.beginPath(); for (const a of list) a.rings.forEach((r) => { path(r); ctx.closePath(); }); ctx.fill("evenodd"); };
      fill(map.boundary, C.land);
      fill(map.green.filter((g) => !/wood|scrub|forest/.test(g.props.kind || "")), C.grass);
      fill(map.green.filter((g) => /wood|scrub|forest/.test(g.props.kind || "")), C.wood);
      fill(map.water, C.water);
      if (map.water.length) {
        ctx.save();
        ctx.beginPath();
        for (const a of map.water) a.rings.forEach((r) => { path(r); ctx.closePath(); });
        ctx.clip("evenodd");
        ctx.globalAlpha = 0.22;
        ctx.fillStyle = dots(C.shore, 5, 1);
        ctx.fillRect(0, 0, w, h);
        ctx.restore();
        ctx.strokeStyle = C.shore;
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        for (const a of map.water) a.rings.forEach((r) => { path(r); ctx.closePath(); });
        ctx.stroke();
      }
      const stroke = (list, color, width, dash) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.setLineDash(dash || []); ctx.beginPath(); for (const a of list) path(a.line); ctx.stroke(); ctx.setLineDash([]); };
      stroke(map.walls, C.wallShade, 1);
      stroke(map.rail, C.railInk, Math.max(2, cam.scale * 2.6));
      if (cam.scale > 0.55) stroke(map.paths, C.footway, Math.max(0.8, cam.scale * 1.1), [Math.max(2, cam.scale * 2), Math.max(3, cam.scale * 3)]);
      stroke(map.roads, C.casing, Math.max(2.6, cam.scale * 7.4));
      stroke(map.roads, C.road, Math.max(1.4, cam.scale * 5.6));

      const raised = cam.tilt > 0.02;
      const onScreen = (b) => { const x = px(b.cx, b.cy), y = py(b.cx, b.cy), r = 260 * cam.scale; return x > -r && x < w + r && y > -r && y < h + r; };
      if (raised) {
        ctx.fillStyle = C.shadow;
        ctx.beginPath();
        for (const b of map.solids) {
          if (!onScreen(b)) continue;
          const k = b.height * 0.55 * cam.tilt;
          b.shape.forEach((p, i) => (i ? ctx.lineTo(px(p[0] + k, p[1] + k * 0.6), py(p[0] + k, p[1] + k * 0.6)) : ctx.moveTo(px(p[0] + k, p[1] + k * 0.6), py(p[0] + k, p[1] + k * 0.6))));
          ctx.closePath();
        }
        ctx.fill();
      }
      const depth = (x, y) => x * Math.sin(cam.rot) + y * Math.cos(cam.rot);
      const things = [];
      for (const b of map.solids) if (onScreen(b)) things.push([depth(b.cx, b.cy), b]);
      const treesNow = cam.scale > 0.32;
      if (treesNow) for (const t of map.trees) {
        const x = px(t[0], t[1]), y = py(t[0], t[1]);
        if (x > -20 && x < w + 20 && y > -30 && y < h + 20) things.push([depth(t[0], t[1]), t]);
      }
      things.sort((a, b) => b[0] - a[0]);
      const windowsOn = raised && cam.scale > 0.45;
      const red = accent();
      for (const [, b] of things) {
        if (Array.isArray(b)) { tree(b); continue; }
        const selected = picked === b;
        const hall = b.cat === "hostel" ? C.paint : null;
        if (raised) {
          const n = b.shape.length;
          let turn = 0;
          for (let i = 0; i < n; i++) { const p = b.shape[i], q = b.shape[(i + 1) % n]; turn += px(p[0], p[1]) * py(q[0], q[1]) - px(q[0], q[1]) * py(p[0], p[1]); }
          for (let i = 0; i < n; i++) {
            const p = b.shape[i], q = b.shape[(i + 1) % n];
            const ax = px(p[0], p[1]), ay = py(p[0], p[1]), bx = px(q[0], q[1]), by = py(q[0], q[1]);
            const len = Math.hypot(bx - ax, by - ay) || 1;
            const nx = ((turn > 0 ? 1 : -1) * (by - ay)) / len, ny = ((turn > 0 ? -1 : 1) * (bx - ax)) / len;
            if (ny < -0.05) continue;
            const lit = Math.max(0, Math.min(1, 0.55 - 0.45 * nx + 0.1 * ny));
            let wall = mix(C.wallShade, C.wallLit, lit);
            if (hall) wall = mix(C.wallShade, C.wallLit, lit * 0.9 + 0.05);
            ctx.fillStyle = selected ? mix(red.length === 7 ? red : "#d44a3f", "#000000", 0.35) : wall;
            ctx.beginPath();
            ctx.moveTo(ax, ay);
            ctx.lineTo(bx, by);
            ctx.lineTo(bx, py(q[0], q[1], b.height));
            ctx.lineTo(ax, py(p[0], p[1], b.height));
            ctx.closePath();
            ctx.fill();
            if (lit < 0.5 && !selected) {
              ctx.globalAlpha = (0.5 - lit) * 0.5;
              ctx.fillStyle = dots("#000000", 4, 0.8);
              ctx.fill();
              ctx.globalAlpha = 1;
            }
            ctx.strokeStyle = C.edge;
            ctx.globalAlpha = 0.45;
            ctx.lineWidth = 0.8;
            ctx.stroke();
            ctx.globalAlpha = 1;
            if (windowsOn && !selected && len > 6) {
              ctx.strokeStyle = C.windowInk;
              ctx.globalAlpha = 0.62;
              ctx.lineWidth = Math.max(1, cam.scale * 0.9);
              ctx.setLineDash([2.4, 1.6, 2.4, 4.5, 2.4, 1.6, 2.4, 7].map((x) => x * Math.max(0.8, cam.scale * 0.7)));
              const inset = 0.12;
              for (let z = 1.9; z < b.height - 0.8; z += 3.3) {
                ctx.beginPath();
                ctx.moveTo(ax + (bx - ax) * inset, py(p[0], p[1], z) + (by - ay) * inset);
                ctx.lineTo(bx - (bx - ax) * inset, py(q[0], q[1], z) - (by - ay) * inset);
                ctx.stroke();
              }
              ctx.setLineDash([]);
              ctx.globalAlpha = 1;
            }
          }
        }
        ctx.fillStyle = selected ? red : b.cat === "academic" || b.cat === "prp" ? C.roofClass : hall ? mix(C.roof, hall, 0.35) : C.roof;
        ctx.strokeStyle = selected ? C.ink : C.edge;
        ctx.lineWidth = selected ? 2 : 1;
        ctx.beginPath();
        path(b.shape, raised ? b.height : 0);
        ctx.closePath();
        for (const hole of b.holes) { path(hole, raised ? b.height : 0); ctx.closePath(); }
        ctx.fill("evenodd");
        ctx.stroke();
      }
      if (!treesNow && map.trees.length) {
        ctx.fillStyle = C.crown;
        ctx.beginPath();
        for (const t of map.trees) { const x = px(t[0], t[1]), y = py(t[0], t[1]); ctx.moveTo(x + 1.2, y); ctx.arc(x, y, 1.2, 0, 7); }
        ctx.fill();
      }
      labels();
    }

    function tree(t) {
      const x = px(t[0], t[1]), r = t[2] * cam.scale, z = t[2] * 1.4;
      const y = py(t[0], t[1], cam.tilt > 0.02 ? z : 0);
      if (r < 1.4) { ctx.fillStyle = C.crown; ctx.fillRect(x - 1, y - 1, 2, 2); return; }
      if (cam.tilt > 0.02) { ctx.fillStyle = C.shadow; ctx.beginPath(); ctx.ellipse(x + r * 0.7, py(t[0], t[1]) - r * 0.2, r, r * 0.6, 0, 0, 7); ctx.fill(); }
      ctx.fillStyle = C.crown;
      ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill();
      ctx.fillStyle = C.crownLit;
      ctx.beginPath(); ctx.arc(x - r * 0.3, y - r * 0.3, r * 0.55, 0, 7); ctx.fill();
    }

    const big = map.solids.filter((b) => b.name).sort((a, b) => b.area - a.area);
    function labels() {
      ctx.font = "600 12.5px 'Segoe UI Variable Text', 'SF Pro Text', -apple-system, Roboto, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = C.land;
      const taken = [];
      const put = (text, x, y, strong) => {
        const tw = ctx.measureText(text).width / 2 + 3;
        if (x < -tw || x > w + tw || y < 0 || y > h) return;
        if (!strong && taken.some((t) => Math.abs(t[0] - x) < t[2] + tw && Math.abs(t[1] - y) < 15)) return;
        taken.push([x, y, tw]);
        ctx.fillStyle = C.ink;
        ctx.strokeText(text, x, y);
        ctx.fillText(text, x, y);
      };
      if (picked) {
        ctx.font = "700 14px 'Segoe UI Variable Text', 'SF Pro Text', -apple-system, Roboto, sans-serif";
        put(picked.name, px(picked.cx, picked.cy), py(picked.cx, picked.cy, picked.height) - 16, true);
        ctx.font = "600 12.5px 'Segoe UI Variable Text', 'SF Pro Text', -apple-system, Roboto, sans-serif";
      }
      if (cam.scale > 0.42) for (const b of big.slice(0, cam.scale > 1.1 ? 120 : 28)) if (b !== picked) put(b.name, px(b.cx, b.cy), py(b.cx, b.cy, cam.tilt > 0.02 ? b.height : 0));
    }

    function frame(now) {
      raf = 0;
      if (!running) return;
      const dt = Math.min(64, now - (last || now));
      last = now;
      if (flight) flight(now);
      else if (orbit) cam.rot += dt * 0.00007 * orbit;
      if (!orbit && !drag && !flight && now - idleAt > 6000) orbit = 1;
      if (inertia) {
        cam.rot += inertia.v;
        inertia.v *= 0.93;
        if (Math.abs(inertia.v) < 0.0004) inertia = null;
      }
      draw();
      raf = requestAnimationFrame(frame);
    }
    const start = () => { if (!running && visible) { running = true; last = 0; raf = requestAnimationFrame(frame); } };
    const stop = () => { running = false; if (raf) cancelAnimationFrame(raf); raf = 0; };

    function fly(to, ms = 1100) {
      const from = { ...cam };
      const t0 = performance.now();
      // Turn the short way round.
      if (to.rot != null) { while (to.rot - from.rot > Math.PI) to.rot -= 2 * Math.PI; while (from.rot - to.rot > Math.PI) to.rot += 2 * Math.PI; }
      flight = (now) => {
        const t = Math.min(1, (now - t0) / ms);
        const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
        for (const k of Object.keys(to)) cam[k] = from[k] + (to[k] - from[k]) * e;
        if (t >= 1) flight = null;
      };
      start();
    }

    function flyTo(q) {
      if (!q) { picked = null; fly({ ...home(), tilt: 1 }); orbit = 1; return null; }
      const n = q.toLowerCase();
      const b = map.solids.find((s) => s.name.toLowerCase() === n) || map.solids.find((s) => s.name.toLowerCase().includes(n));
      if (!b) return null;
      picked = b;
      orbit = 0.35;
      fly({ x: b.cx, y: b.cy, scale: clampScale(Math.max(1.35, Math.min(2.6, 220 / Math.sqrt(b.area + 1)))) });
      return b;
    }

    // ---- hands on it ----------------------------------------------------------------------
    let drag = null, inertia = null;
    const pts = new Map();
    const hold = () => { orbit = 0; flight = null; idleAt = performance.now(); opts.onTouch?.(); };
    canvas.addEventListener("pointerdown", (e) => {
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (e.pointerType === "mouse" && e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, moved: 0, axis: null, t: performance.now() };
      inertia = null;
      if (pts.size === 2) { const [a, b] = [...pts.values()]; drag.pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); drag.scale = cam.scale; }
    });
    canvas.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId) || !drag) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2 && drag.pinch) {
        const [a, b] = [...pts.values()];
        cam.scale = clampScale(drag.scale * (Math.hypot(a[0] - b[0], a[1] - b[1]) / drag.pinch));
        hold();
        if (!running) draw();
        return;
      }
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      drag.moved += Math.abs(dx) + Math.abs(dy);
      // On touch a vertical swipe still scrolls the page; only a sideways one turns the map.
      if (!drag.axis && drag.moved > 6) drag.axis = Math.abs(dx) > Math.abs(dy) || e.pointerType === "mouse" ? "turn" : "page";
      if (drag.axis !== "turn") return;
      if (!canvas.hasPointerCapture(e.pointerId)) canvas.setPointerCapture(e.pointerId);
      hold();
      const v = dx * 0.006;
      cam.rot += v;
      inertia = { v: v * 0.6 };
      if (e.pointerType === "mouse") cam.tilt = Math.max(0.35, Math.min(1, cam.tilt - dy * 0.004));
      drag.x = e.clientX;
      drag.y = e.clientY;
      if (!running) draw();
    });
    const up = (e) => {
      const wasTap = drag && drag.moved < 6 && performance.now() - drag.t < 400;
      pts.delete(e.pointerId);
      if (wasTap && e.type === "pointerup") {
        const r = canvas.getBoundingClientRect();
        const sx = e.clientX - r.left, sy = e.clientY - r.top;
        // The roof under the finger: nearest first, as they're drawn.
        const hit = [...map.solids].sort((a, b) => (a.cx * Math.sin(cam.rot) + a.cy * Math.cos(cam.rot)) - (b.cx * Math.sin(cam.rot) + b.cy * Math.cos(cam.rot))).find((b) => {
          const ring = b.shape.map((p) => [px(p[0], p[1]), py(p[0], p[1], cam.tilt > 0.02 ? b.height : 0)]);
          return b.name && inRing(ring, sx, sy);
        });
        if (hit) { hold(); picked = hit; opts.onPick?.(hit); }
      }
      if (pts.size < 2 && drag) drag.pinch = null;
      if (!pts.size) drag = null;
    };
    canvas.addEventListener("pointerup", up);
    canvas.addEventListener("pointercancel", up);
    canvas.addEventListener("wheel", (e) => {
      if (!e.ctrlKey && !e.metaKey) { opts.onScrollHint?.(); return; }
      e.preventDefault();
      hold();
      const before = ground(e.offsetX, e.offsetY);
      cam.scale = clampScale(cam.scale * Math.exp(-e.deltaY * 0.0022));
      const after = ground(e.offsetX, e.offsetY);
      cam.x += before[0] - after[0];
      cam.y += before[1] - after[1];
      if (!running) draw();
    }, { passive: false });
    canvas.addEventListener("keydown", (e) => {
      const k = { ArrowLeft: -0.12, ArrowRight: 0.12 }[e.key];
      if (k) { hold(); cam.rot += k; draw(); e.preventDefault(); }
      if (e.key === "+" || e.key === "=") { hold(); cam.scale = clampScale(cam.scale * 1.2); draw(); }
      if (e.key === "-") { hold(); cam.scale = clampScale(cam.scale / 1.2); draw(); }
    });
    canvas.tabIndex = 0;

    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([en]) => { visible = en.isIntersecting; visible ? start() : stop(); }, { threshold: 0.05 }).observe(canvas);
    resize();
    return { flyTo, cam, redraw: draw, reduce() { orbit = 0; } };
  }

  async function load(base = "data/") {
    const [campus, geo] = await Promise.all(["campus", "geo"].map((f) => fetch(`${base}${f}.json`).then((r) => r.json())));
    return build(campus, geo);
  }

  return { load, mount };
})();
