// Interactive preview of the app's offline campus. Geometry is baked once by
// tools/bake-preview.cjs. One camera drives both the GPU and the label overlay.
"use strict";
const Campus = (() => {
  async function load(base = "data/") {
    const get = async name => {
      const r = await fetch(base + "preview." + name);
      if (!r.ok) throw Error("Missing campus preview");
      return r;
    };
    const [map, bytes] = await Promise.all([
      get("json").then(r => r.json()),
      get("bin").then(r => new Response(r.body.pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()),
    ]);
    const points = map.solids.flatMap(b => b.shape);
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    map.bounds = { minX: Math.min(...xs), maxX: Math.max(...xs), minY: Math.min(...ys), maxY: Math.max(...ys) };
    map.bytes = bytes;
    return map;
  }

  function renderer(layer, map) {
    const gl = layer.getContext("webgl", { alpha: false, antialias: true, powerPreference: "low-power" });
    if (!gl) throw Error("WebGL unavailable");
    const program = gl.createProgram();
    function shader(type, code) {
      const s = gl.createShader(type);
      gl.shaderSource(s, code);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(program, s);
      gl.deleteShader(s);
    }
    shader(gl.VERTEX_SHADER, `
      attribute vec3 point;
      attribute vec4 paint;
      uniform vec4 camera;
      uniform vec4 view;
      uniform float selected;
      varying lowp vec3 color;
      void main() {
        vec3 p = point / 16.0;
        vec2 v = p.xy - camera.xy;
        float x = dot(v, vec2(camera.z, -camera.w));
        float y = dot(v, camera.wz);
        gl_Position = vec4(x * view.x, (y * view.z + p.z * view.w) * view.y,
                           (y * view.w - p.z * view.z) / 4000.0, 1.);
        color = mix(paint.rgb, vec3(.86,.27,.21), abs(paint.w*255. - selected) < .5 ? .53 : 0.);
      }`);
    shader(gl.FRAGMENT_SHADER, `
      varying lowp vec3 color;
      void main() { gl_FragColor = vec4(color,1.); }`);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(program));
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, map.bytes, gl.STATIC_DRAW);
    const attr = (name, n, type, offset) => {
      const i = gl.getAttribLocation(program, name);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, n, type, offset !== 0, 10, offset);
    };
    attr("point", 3, gl.SHORT, 0);
    attr("paint", 4, gl.UNSIGNED_BYTE, 6);
    const uniform = name => gl.getUniformLocation(program, name);
    const camera = uniform("camera"), view = uniform("view"), selected = uniform("selected");
    gl.clearColor(.043,.047,.055,1);
    gl.depthFunc(gl.LEQUAL);
    return (cam, w, h, picked) => {
      const c = Math.cos(cam.rot), s = Math.sin(cam.rot), sy = 1 - .4*cam.tilt, lift = .85*cam.tilt;
      gl.viewport(0, 0, layer.width, layer.height);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.uniform4f(camera, cam.x, cam.y, c, s);
      gl.uniform4f(view, 2*cam.scale/w, 2*cam.scale/h, sy, lift);
      gl.uniform1f(selected, picked?.id ?? -1);
      gl.disable(gl.DEPTH_TEST);
      gl.drawArrays(gl.TRIANGLES, 0, map.ground);
      gl.enable(gl.DEPTH_TEST);
      // Merge consecutive visible ranges so an overview is a single building draw.
      let start = 0, count = 0;
      for (const b of map.solids) {
        const x = b.cx - cam.x, y = b.cy - cam.y;
        if (Math.abs(x*c-y*s) > w/(2*cam.scale)+b.r ||
            Math.abs(x*s+y*c) * sy > h/(2*cam.scale)+b.r+b.height) continue;
        if (start + count !== b.start) {
          if (count) gl.drawArrays(gl.TRIANGLES, start, count);
          start = b.start;
          count = 0;
        }
        count += b.count;
      }
      if (count) gl.drawArrays(gl.TRIANGLES, start, count);
    };
  }

  function inRing(ring, x, y) {
    let inside = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  }
  function mount(canvas, map, opts = {}) {
    const layer = document.createElement("canvas");
    layer.setAttribute("aria-hidden", "true");
    layer.style.pointerEvents = "none";
    let render = renderer(layer, map);
    canvas.before(layer);
    const ctx = canvas.getContext("2d");
    let w = 1, h = 1, ratio = 1;
    const cam = { x: 0, y: 0, scale: 0.4, rot: -0.5, tilt: 1 };
    let visible = false, lost = false, reduced = false, raf = 0, last = 0;
    let flight = null;
    let picked = null;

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

    let topBottom, topWidth, bottomTop;
    function resize() {
      const r = canvas.getBoundingClientRect();
      const lede = canvas.parentElement.querySelector('.lede').getBoundingClientRect();
      topBottom = lede.bottom - r.top + 14;
      topWidth = lede.right - r.left + 10;
      bottomTop = canvas.parentElement.querySelector('.bottom').getBoundingClientRect().top - r.top - 12;
      ratio = Math.min(devicePixelRatio || 1, r.width < 700 ? 1.5 : 2);
      w = Math.max(1, r.width);
      h = Math.max(1, r.height);
      canvas.width = layer.width = Math.round(w * ratio);
      canvas.height = layer.height = Math.round(h * ratio);
      if (!flight && !picked && !drag) Object.assign(cam, home());
      start();
    }


    function draw() {
      render(cam, w, h, picked);
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.clearRect(0,0,w,h);
      labels();
    }
    const widths = new Map();
    const big = map.solids.filter((b) => b.name).sort((a, b) => b.area - a.area);
    function labels() {
      ctx.font = "600 12.5px 'Segoe UI Variable Text', 'SF Pro Text', -apple-system, Roboto, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.lineWidth = 3.5;
      ctx.strokeStyle = "#221e1b";
      const taken = [];
      const put = (text, x, y, strong) => {
        const key = text + strong;
        if (!widths.has(key)) widths.set(key, ctx.measureText(text).width / 2 + 3);
        const tw = widths.get(key);
        if (x < tw || x > w - tw || y < 10 || y > bottomTop || (y < topBottom && x - tw < topWidth)) return;
        if (!strong && taken.some((t) => Math.abs(t[0] - x) < t[2] + tw && Math.abs(t[1] - y) < 15)) return;
        taken.push([x, y, tw]);
        ctx.fillStyle = "#eceae4";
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


    // Coalesce input events into one frame. A settled camera consumes no frames.
    function frame(now) {
      raf = 0;
      if (!visible || document.hidden || lost) return;
      const dt = Math.min(50, now - (last || now - 16));
      last = now;
      if (flight) flight(now);
      else if (inertia && !drag) {
        cam.rot += inertia.v * dt / 16;
        inertia.v *= Math.pow(.89, dt/16);
        if (Math.abs(inertia.v) < .0005) inertia = null;
      }
      draw();
      if (flight || (inertia && !drag)) start();
    }
    function start() {
      if (!raf && visible && !lost && !document.hidden) raf = requestAnimationFrame(frame);
    }
    function stop() {
      cancelAnimationFrame(raf);
      raf = last = 0;
    }

    function fly(to, ms = 1100) {
      inertia = null;
      if (reduced) { flight = null; Object.assign(cam, to); start(); return; }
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
      if (!q) { picked = null; fly({ ...home(), tilt: 1 }); return null; }
      const n = q.toLowerCase();
      const b = map.solids.find((s) => s.name.toLowerCase() === n) || map.solids.find((s) => s.name.toLowerCase().includes(n));
      if (!b) return null;
      picked = b;
      const radius = Math.max(1, ...b.shape.map(([x,y]) => Math.hypot(x - b.cx, y - b.cy)));
      const zoom = Math.max(1.35, Math.min(2.6, 220 / Math.sqrt(b.area + 1)));
      fly({ x: b.cx, y: b.cy, scale: clampScale(Math.min(w * .47 / radius, zoom)) });
      return b;
    }

    // ---- hands on it ----------------------------------------------------------------------
    let drag = null, inertia = null;
    const pts = new Map();
    const hold = () => { flight = null; start(); opts.onTouch?.(); };
    canvas.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      canvas.setPointerCapture(e.pointerId);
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
        start();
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
      inertia = reduced ? null : { v: Math.max(-.04, Math.min(.04, v * .5)) };
      if (e.pointerType === "mouse") cam.tilt = Math.max(0.35, Math.min(1, cam.tilt - dy * 0.004));
      drag.x = e.clientX;
      drag.y = e.clientY;
      start();
    });
    const up = (e) => {
      const wasTap = pts.has(e.pointerId) && !drag?.pinch && drag && drag.moved < 6 && performance.now() - drag.t < 400;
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
      if (pts.size === 1 && drag) {
        const [x,y] = pts.values().next().value;
        Object.assign(drag, { x, y, moved: 10 });
      }
      if (!pts.size) drag = null;
      if (e.type === "pointercancel") inertia = null;
      start();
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
      start();
    }, { passive: false });
    canvas.addEventListener("keydown", (e) => {
      const k = { ArrowLeft: -0.12, ArrowRight: 0.12 }[e.key];
      if (k) { hold(); cam.rot += k; start(); e.preventDefault(); }
      if (e.key === "+" || e.key === "=") { hold(); cam.scale = clampScale(cam.scale * 1.2); start(); }
      if (e.key === "-") { hold(); cam.scale = clampScale(cam.scale / 1.2); start(); }
    });
    canvas.tabIndex = 0;


    layer.addEventListener("webglcontextlost", e => { e.preventDefault(); lost = true; stop(); });
    layer.addEventListener("webglcontextrestored", () => { render = renderer(layer, map); lost = false; start(); });
    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([en]) => {
      visible = en.isIntersecting;
      if (visible) start(); else stop();
    }).observe(canvas);
    document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
    resize();
    return { flyTo, cam, redraw: start, reduce() { reduced = true; inertia = null; } };
  }
  return { load, mount };
})();
