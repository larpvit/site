// app.larpvit.me: the motion and the toys. No libraries.
"use strict";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const still = matchMedia("(prefers-reduced-motion: reduce)").matches || /[?&]still\b/.test(location.search);
if (still) document.documentElement.classList.add("still");
const REPO = "larpvit/larpvit-app";

/* ---- words that rise ---------------------------------------------------------------------- */

function splitWords(el) {
  let i = 0;
  const walk = (node) => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === 3) {
        const parts = child.textContent.split(/(\s+)/);
        const frag = document.createDocumentFragment();
        for (const part of parts) {
          if (!part) continue;
          if (/^\s+$/.test(part)) { frag.append(document.createTextNode(" ")); continue; }
          const w = document.createElement("span");
          w.className = "w";
          const inner = document.createElement("span");
          inner.style.setProperty("--i", i++);
          inner.textContent = part;
          w.append(inner);
          frag.append(w);
        }
        child.replaceWith(frag);
      } else if (child.nodeType === 1) {
        // A two-ink word moves as one piece, so its second plate stays with it.
        if (child.classList.contains("reg")) {
          const w = document.createElement("span");
          w.className = "w";
          const inner = document.createElement("span");
          inner.style.setProperty("--i", i++);
          child.replaceWith(w);
          inner.append(child);
          w.append(inner);
        } else if (child.classList.contains("line")) {
          walk(child);
        } else {
          walk(child);
        }
      }
    }
  };
  walk(el);
}
$$(".split").forEach(splitWords);

/* ---- printing in ------------------------------------------------------------------------- */

const seen = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add("in");
    e.target.querySelectorAll(".reg").forEach((r) => r.classList.add("in"));
    seen.unobserve(e.target);
    e.target.dispatchEvent(new CustomEvent("seen"));
  }
}, { rootMargin: "0px 0px -12% 0px", threshold: 0.12 });
$$("[data-reveal], .split, .giant, .reg").forEach((el) => seen.observe(el));

/* ---- numbers that count up ---------------------------------------------------------------- */

function countUp(el) {
  const to = parseFloat(el.dataset.count);
  const dec = +(el.dataset.dec || 0);
  const plus = el.hasAttribute("data-plus");
  if (still) { el.textContent = to.toFixed(dec) + (plus ? "+" : ""); return; }
  const t0 = performance.now(), ms = 1400;
  const step = (now) => {
    const t = clamp((now - t0) / ms);
    const e = 1 - (1 - t) ** 4;
    el.textContent = (to * e).toFixed(dec) + (plus && t === 1 ? "+" : "");
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
const counters = new IntersectionObserver((entries) => {
  for (const e of entries) if (e.isIntersecting) { countUp(e.target); counters.unobserve(e.target); }
}, { threshold: 0.6 });
$$("[data-count]").forEach((el) => counters.observe(el));

/* ---- the nav ------------------------------------------------------------------------------ */

const nav = $("#nav");
let lastY = scrollY;

/* ---- one scroll loop for everything that follows the page --------------------------------- */

const onScroll = [];
let ticking = false;
function tick() {
  ticking = false;
  const y = scrollY;
  nav.classList.toggle("solid", y > 20);
  nav.classList.toggle("hide", y > 500 && y > lastY + 2 && !document.activeElement?.closest?.(".nav"));
  if (y < lastY - 2 || y < 500) nav.classList.remove("hide");
  lastY = y;
  for (const f of onScroll) f(y);
}
addEventListener("scroll", () => { if (!ticking) { ticking = true; requestAnimationFrame(tick); } }, { passive: true });
addEventListener("resize", () => requestAnimationFrame(tick));

/* ---- hero --------------------------------------------------------------------------------- */

{
  const go = () => { $(".hero h1").classList.add("in"); $(".hero h1 .reg")?.classList.add("in"); };
  requestAnimationFrame(go);
  setTimeout(go, 120);
}
{
  const stage = $("#stage"), tilt = $("#stage .tilt");
  onScroll.push(() => {
    const r = stage.getBoundingClientRect();
    const vh = innerHeight;
    const lean = still ? 0 : clamp((r.top - vh * 0.1) / (vh * 0.55));
    tilt.style.setProperty("--lean", lean.toFixed(4));
  });
  // The phone's notifications, one after another.
  const toasts = $$("#toasts .toast");
  toasts.forEach((t, i) => setTimeout(() => t.classList.add("in"), still ? 0 : 1300 + i * 650));
}

/* ---- ticker: drifts, and runs faster while you scroll -------------------------------------- */

{
  const rows = $$(".ticker .row");
  rows.forEach((r) => { r.innerHTML += r.innerHTML; });
  const pos = rows.map(() => 0);
  let boost = 0, prev = scrollY, visible = false;
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; }).observe($(".ticker"));
  const run = () => {
    const y = scrollY;
    boost = lerp(boost, Math.min(40, Math.abs(y - prev)), 0.12);
    prev = y;
    if (visible && !still) rows.forEach((r, i) => {
      const dir = +r.dataset.dir;
      const half = r.scrollWidth / 2;
      pos[i] = (pos[i] + 0.5 + boost * 0.35) % half;
      const x = dir > 0 ? -pos[i] : pos[i] - half;
      r.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
    });
    requestAnimationFrame(run);
  };
  requestAnimationFrame(run);
}

/* ---- the skip calculator, by VIT's rule: rounded up, 100·attended > 74·total --------------- */

const Rules = {
  percent: (a, t) => (t === 0 ? 100 : Math.ceil((a * 100) / t)),
  atRisk: (a, t) => t > 0 && 100 * a <= 74 * t,
  canSkip: (a, t) => (Rules.atRisk(a, t) ? 0 : Math.max(0, Math.floor((100 * a - 74 * t - 1) / 74))),
  mustAttend: (a, t) => (Rules.atRisk(a, t) ? Math.floor((74 * t - 100 * a) / 26) + 1 : 0),
};
const skipsLeft = (n) => (n === 0 ? "no skips left" : n === 1 ? "1 skip left" : `${n} skips left`);
{
  const card = $("#calc");
  const pc = $("#pc"), what = $("#what"), ratio = $("#ratio"), meter = $("#meter"), hist = $("#history"), nt = $("#nt"), nb = $("#nb");
  let course, a, t, log;
  const pick = (btn) => {
    $$(".courses button", card).forEach((b) => b.setAttribute("aria-pressed", b === btn));
    course = { name: btn.dataset.name, room: btn.dataset.room, a: +btn.dataset.a, t: +btn.dataset.t };
    a = course.a; t = course.t;
    // The last few classes: mostly there, a miss or two, so the strip looks lived in.
    const misses = t - a;
    log = Array.from({ length: 16 }, (_, i) => ((i * 7 + course.t) % 16 < Math.min(6, Math.round((misses / t) * 16 + 1)) ? 0 : 1));
    paint(true);
  };
  const paint = (all) => {
    const p = Rules.percent(a, t);
    const risk = Rules.atRisk(a, t);
    pc.innerHTML = `${p}<sup>%</sup>`;
    pc.classList.toggle("low", risk);
    meter.style.width = `${Math.min(100, (a / Math.max(1, t)) * 100)}%`;
    meter.classList.toggle("low", risk);
    ratio.textContent = `${a} of ${t} classes`;
    if (risk) {
      const n = Rules.mustAttend(a, t);
      what.textContent = `Attend next ${n}`;
      nt.textContent = `${course.name} · ${p}%`;
      nb.textContent = `Below 75 · attend next ${n}`;
    } else {
      const n = Rules.canSkip(a, t);
      what.textContent = n === 0 ? "Don't skip" : skipsLeft(n).replace(/^./, (c) => c.toUpperCase());
      nt.textContent = `${course.name} · ${skipsLeft(n)}`;
      nb.textContent = `${p}% · ${a}/${t}`;
    }
    if (all) {
      hist.innerHTML = log.map((v) => `<i class="${v ? "" : "a"}"></i>`).join("");
    }
  };
  const push = (v) => {
    log.push(v);
    log.shift();
    const first = hist.firstElementChild;
    first?.remove();
    const cell = document.createElement("i");
    cell.className = (v ? "" : "a") + " new";
    hist.append(cell);
  };
  $("#attend").onclick = () => { a++; t++; push(1); paint(); };
  $("#miss").onclick = () => { t++; push(0); paint(); };
  $("#reset").onclick = () => pick($('.courses button[aria-pressed="true"]', card));
  $$(".courses button", card).forEach((b) => (b.onclick = () => pick(b)));
  pick($(".courses button", card));
}

/* ---- developer options -------------------------------------------------------------------- */

{
  const dev = $("#dev"), sw = $("#devswitch");
  const set = (on) => { sw.setAttribute("aria-checked", on); dev.classList.toggle("on", on); };
  sw.onclick = () => set(sw.getAttribute("aria-checked") !== "true");
  sw.onkeydown = (e) => { if (e.key === " " || e.key === "Enter") { e.preventDefault(); sw.click(); } };
  let once = false;
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !once) { once = true; setTimeout(() => set(true), still ? 0 : 900); }
  }, { threshold: 0.45 }).observe(dev);
}

/* ---- assignments: one scroll, five steps -------------------------------------------------- */

{
  const sec = $("#assignments");
  const steps = $$("#steps li");
  const pg = [$("#pg1"), $("#pg2"), $("#pg3")];
  const shots = $$("#shots i");
  const flash = $("#flash"), shutter = $("#shutter"), pdf = $("#pdf"), size = $("#size"), mb = $("#mb"), mbbar = $("#mbbar"), done = $("#done"), count = $("#pagecount"), prog = $("#sprog");
  const corners = $$(".view .corner");
  let flashed = -1;
  const seg = (p, i) => clamp((p - i / 5) * 5);
  const ease = (t) => 1 - (1 - t) ** 3;
  onScroll.push(() => {
    const r = sec.getBoundingClientRect();
    const p = clamp(-r.top / (r.height - innerHeight));
    if (r.bottom < -200 || r.top > innerHeight + 200) return;
    const at = Math.min(4, Math.floor(p * 5));
    steps.forEach((li, i) => li.classList.toggle("on", i === at));
    prog.style.setProperty("--p", p.toFixed(3));

    // 1. scanning: three shots, a flash each.
    const s0 = seg(p, 0);
    const n = s0 >= 0.85 ? 3 : s0 >= 0.55 ? 2 : s0 >= 0.25 ? 1 : 0;
    shots.forEach((s, i) => s.classList.toggle("on", i < n));
    if (n !== flashed && n > 0 && at === 0 && !still) { flash.animate([{ opacity: 0.85 }, { opacity: 0 }], { duration: 380, easing: "ease-out" }); }
    flashed = n;
    count.textContent = at === 0 ? `PAGE ${Math.min(3, n + 1)}` : at === 1 ? "CROP" : at === 2 ? "3 PAGES" : at === 3 ? "COMPRESS" : "UPLOAD";
    shutter.style.opacity = at === 0 ? 1 : 0;
    $("#shots").style.opacity = at <= 1 ? 1 : 0;

    // 2. straightening: the top page comes flat and crisp, the corners close on it.
    const s1 = ease(seg(p, 1));
    const skew = 1 - s1;
    pg[0].style.transform = `rotateX(${18 * skew}deg) rotateZ(${-7 * skew}deg) scale(${lerp(0.9, 1, s1)})`;
    pg[0].style.filter = `contrast(${lerp(0.75, 1.25, s1)}) brightness(${lerp(0.78, 1.05, s1)}) sepia(${lerp(0.5, 0, s1)})`;
    corners.forEach((c) => { c.style.inset = ""; });
    const inset = lerp(0, 9, s1);
    corners[0].style.left = corners[2].style.left = `${lerp(0, 11, s1)}%`;
    corners[1].style.right = corners[3].style.right = `${lerp(0, 11, s1)}%`;
    corners[0].style.top = corners[1].style.top = `${inset}%`;
    corners[2].style.bottom = corners[3].style.bottom = `${inset}%`;

    // 3. one PDF: the pages fan in behind, then fold into the file.
    const s2 = ease(seg(p, 2));
    const fan = clamp(s2 * 2), fold = clamp(s2 * 2 - 1);
    pg[1].style.opacity = pg[2].style.opacity = at >= 2 ? 1 - fold : 0;
    pg[1].style.transform = `translate(${lerp(0, 10, fan)}%, ${lerp(0, -6, fan)}%) rotate(${lerp(0, 4, fan)}deg) scale(${lerp(1, 0.5, fold)})`;
    pg[2].style.transform = `translate(${lerp(0, 20, fan)}%, ${lerp(0, -12, fan)}%) rotate(${lerp(0, 8, fan)}deg) scale(${lerp(1, 0.5, fold)})`;
    if (at >= 2) pg[0].style.transform += ` scale(${lerp(1, 0.5, fold)})`;
    pg[0].style.opacity = at >= 2 ? 1 - fold : 1;
    $$(".view .corner").forEach((c) => (c.style.opacity = at >= 2 ? 1 - fan : 1));
    pdf.style.opacity = at >= 2 ? fold : 0;
    pdf.style.transform = `translate(-50%, -50%) scale(${lerp(0.7, 1, fold)})`;

    // 4. under 4 MB: the number falls, the bar slips under the line.
    const s3 = ease(seg(p, 3));
    const size0 = 11.8, size1 = 3.4;
    const now = lerp(size0, size1, s3);
    size.style.opacity = at >= 3 ? Math.min(1, seg(p, 3) * 4) : 0;
    mb.textContent = `${now.toFixed(1)} MB`;
    const ok = now < 4;
    mb.className = ok ? "ok" : "big";
    mbbar.className = ok ? "ok" : "";
    mbbar.style.width = `${(now / 11.1) * 100}%`;
    pdf.style.top = at >= 3 ? `${lerp(42, 36, Math.min(1, seg(p, 3) * 3))}%` : "42%";

    // 5. uploaded.
    const s4 = seg(p, 4);
    done.style.opacity = at >= 4 ? Math.min(1, s4 * 3) : 0;
    done.classList.toggle("sent", at >= 4 && s4 > 0.25);
  });
}

/* ---- the lock screen fills up -------------------------------------------------------------- */

{
  const stack = $$("#stack .toast");
  let once = false;
  new IntersectionObserver(([e]) => {
    if (!e.isIntersecting || once) return;
    once = true;
    stack.forEach((t, i) => setTimeout(() => t.classList.add("in"), still ? 0 : 300 + i * 420));
  }, { threshold: 0.4 }).observe($("#lock"));
}

/* ---- the campus --------------------------------------------------------------------------- */

{
  const canvas = $("#campus"), hint = $("#maphint");
  let map = null, view = null, loading = false;
  const hide = () => hint.classList.add("gone");
  const begin = async () => {
    if (loading) return;
    loading = true;
    try {
      map = await Campus.load("data/");
      view = Campus.mount(canvas, map, {
        onTouch: hide,
        onPick: (b) => { $$("#fly button").forEach((x) => x.classList.remove("on")); hide(); },
        onScrollHint: () => { hint.textContent = "Ctrl + scroll to zoom"; hint.classList.remove("gone"); clearTimeout(begin.t); begin.t = setTimeout(hide, 1600); },
      });
      if (still) view.reduce();
      setTimeout(hide, 5000);
    } catch (e) {
      // No data: a still of the map instead.
      canvas.replaceWith(Object.assign(document.createElement("img"), { src: "img/d-dark-map.jpg", alt: "The campus map", style: "position:absolute;inset:0;width:100%;height:100%;object-fit:cover" }));
      hint.remove();
    }
  };
  new IntersectionObserver(([e]) => { if (e.isIntersecting) begin(); }, { rootMargin: "800px 0px" }).observe(canvas);
  $$("#fly button").forEach((b) => b.addEventListener("click", () => {
    if (!view) return;
    $$("#fly button").forEach((x) => x.classList.toggle("on", x === b && !!b.dataset.q));
    view.flyTo(b.dataset.q);
    hide();
  }));
}

/* ---- screens, day and night --------------------------------------------------------------- */

{
  const S = {
    today: ["home", "today", "Today", "Your attendance, the next class, what's due and how long until CAT2."],
    attendance: ["attendance", "attendance", "Attendance", "Every course, worst first, with what you can skip and a strip of the last classes."],
    week: ["week", "grid", "Week", "Your timetable as a day, a grid or a month, with skip mode for the day you're eyeing."],
    grades: ["grades", "grades", "Grades", "CGPA, credits by grade and a planner for the grades you need."],
    mess: ["mess", "mess", "Mess", "The week's menu with each meal's hours. The meal that's on now is the red one."],
    map: ["map", "map", "Map", "The campus in 3D, with your next class one tap away."],
  };
  const sec = $("#screens"), tabs = $$("#tabs [role=tab]"), pill = $("#tabs .pill"), bar = $("#tabbar");
  const dswap = $("#dswap"), pswap = $("#pswap"), dn = $("#daynight");
  let key = "today", day = false, timer = null, inView = false, anim = null;
  const src = (k) => {
    const [d, p] = S[k];
    return [`img/d-${day ? "light" : "dark"}-${d}.jpg`, `img/p-${day ? "light" : "dark"}-${p}.jpg`];
  };
  const swap = (box, url, alt) => {
    const ticket = (box._t = (box._t || 0) + 1);
    const cur = box.querySelector("img:not(.next)");
    if (cur && cur.getAttribute("src") === url) return;
    const img = new Image();
    img.src = url;
    img.alt = alt;
    img.className = "next";
    // Quick clicks start several swaps; only the newest lands, and it clears only what came before it.
    const go = () => {
      if (ticket !== box._t) return;
      box.append(img);
      requestAnimationFrame(() => requestAnimationFrame(() => img.classList.add("go")));
      setTimeout(() => {
        if (!img.isConnected) return;
        for (let x = img.previousElementSibling; x; ) { const p = x.previousElementSibling; if (x.tagName === "IMG") x.remove(); x = p; }
        img.classList.remove("next", "go");
      }, 950);
    };
    img.decode ? img.decode().then(go, go) : (img.onload = go);
  };
  const place = () => {
    const on = tabs.find((t) => t.dataset.k === key);
    pill.style.left = `${on.offsetLeft}px`;
    pill.style.width = `${on.offsetWidth}px`;
    bar.style.left = `${on.offsetLeft + 12}px`;
    bar.style.width = `${on.offsetWidth - 24}px`;
    // On a phone the tabs scroll sideways: keep the one that's on in view.
    const box = $("#tabs");
    if (box.scrollWidth > box.clientWidth) box.scrollTo({ left: on.offsetLeft - (box.clientWidth - on.offsetWidth) / 2, behavior: still ? "auto" : "smooth" });
  };
  const show = (k) => {
    key = k;
    tabs.forEach((t) => t.setAttribute("aria-selected", t.dataset.k === k));
    place();
    const [d, p] = src(k);
    swap(dswap, d, `larpVIT on a computer: ${S[k][2]}`);
    swap(pswap, p, `larpVIT on a phone: ${S[k][2]}`);
    $("#cap-t").textContent = S[k][2];
    $("#cap-s").textContent = S[k][3];
    restart();
  };
  const restart = () => {
    clearTimeout(timer);
    anim?.cancel();
    if (!inView || still) return;
    anim = bar.animate([{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }], { duration: 5200, easing: "linear", fill: "forwards" });
    timer = setTimeout(() => {
      const i = tabs.findIndex((t) => t.dataset.k === key);
      show(tabs[(i + 1) % tabs.length].dataset.k);
    }, 5200);
  };
  tabs.forEach((t) => t.addEventListener("click", () => show(t.dataset.k)));
  $("#tabs").addEventListener("keydown", (e) => {
    const i = tabs.findIndex((t) => t.dataset.k === key);
    const j = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : null;
    if (j == null) return;
    const t = tabs[(j + tabs.length) % tabs.length];
    t.focus();
    show(t.dataset.k);
  });
  dn.addEventListener("click", () => {
    day = !day;
    dn.setAttribute("aria-checked", day);
    sec.classList.toggle("day", day);
    show(key);
  });
  new IntersectionObserver(([e]) => { inView = e.isIntersecting; restart(); }, { threshold: 0.35 }).observe(sec);
  addEventListener("resize", place);
  document.fonts?.ready.then(place);
  place();
  // Warm the other pictures once the section is near.
  new IntersectionObserver(([e], o) => {
    if (!e.isIntersecting) return;
    o.disconnect();
    for (const k of Object.keys(S)) for (const v of [false, true]) { const [d, p] = S[k]; [`img/d-${v ? "light" : "dark"}-${d}.jpg`, `img/p-${v ? "light" : "dark"}-${p}.jpg`].forEach((u) => (new Image().src = u)); }
  }, { rootMargin: "600px 0px" }).observe(sec);
}

/* ---- the mascot --------------------------------------------------------------------------- */

{
  const face = $("#face"), btn = $("#shuffle");
  const theme = () => {
    const css = getComputedStyle(document.documentElement);
    return { a: css.getPropertyValue("--red").trim(), b: css.getPropertyValue("--red2").trim(), text: "#141415", raised: "#e5dccb" };
  };
  let m = null;
  const draw = () => { if (m) face.innerHTML = Mascot.svg(m, { view: Mascot.BUST, theme: theme() }); };
  const next = () => {
    if (!Mascot.parts) return;
    m = Mascot.shuffle();
    face.classList.remove("spin");
    void face.offsetWidth;
    face.classList.add("spin");
    draw();
  };
  new IntersectionObserver(([e], o) => {
    if (!e.isIntersecting) return;
    o.disconnect();
    Mascot.load("data/mascot.json").then(next);
  }, { rootMargin: "400px 0px" }).observe(face);
  btn.addEventListener("click", next);
  document.addEventListener("accent", draw);
}

/* ---- leave planner ------------------------------------------------------------------------ */

{
  // Classes a day, Monday first, for four courses of the demo week.
  const C = [
    { name: "Calculus", a: 33, t: 38, days: [0, 1, 1, 0, 1, 1, 0] },
    { name: "Applied Science", a: 31, t: 40, days: [1, 0, 1, 1, 1, 0, 0] },
    { name: "Technical English", a: 34, t: 42, days: [1, 0, 0, 1, 0, 0, 0] },
    { name: "Programming Basics", a: 17, t: 22, days: [0, 2, 0, 0, 0, 0, 0] },
  ];
  const bars = $("#bars");
  const away = new Set();
  const paint = () => {
    bars.innerHTML = C.map((c) => {
      const miss = [...away].reduce((s, d) => s + c.days[d], 0);
      const t = c.t + miss;
      const p = Rules.percent(c.a, t);
      const low = Rules.atRisk(c.a, t);
      return `<div class="${low ? "low" : ""}"><span>${c.name}</span><i style="--w:${Math.min(100, (c.a / t) * 100).toFixed(1)}%"></i><b>${p}%</b></div>`;
    }).join("");
  };
  $$("#days button").forEach((b) => b.addEventListener("click", () => {
    const d = +b.dataset.d;
    away.has(d) ? away.delete(d) : away.add(d);
    b.setAttribute("aria-pressed", away.has(d));
    paint();
  }));
  paint();
}

/* ---- accent colours: the page takes the one you tap ---------------------------------------- */

{
  const root = document.documentElement;
  const set = (c, c2, btn) => {
    root.style.setProperty("--red", c);
    root.style.setProperty("--red2", c2);
    $$("#accents button").forEach((b) => b.setAttribute("aria-pressed", b === btn));
    document.dispatchEvent(new Event("accent"));
  };
  $$("#accents button").forEach((b) => b.addEventListener("click", () => {
    set(b.dataset.c, b.dataset.c2, b);
    try { localStorage.setItem("accent", b.dataset.c); } catch {}
  }));
  try {
    const saved = localStorage.getItem("accent");
    const b = saved && $(`#accents button[data-c="${saved}"]`);
    if (b) set(b.dataset.c, b.dataset.c2, b);
  } catch {}
}

/* ---- downloads: the latest release, and the one for this device ---------------------------- */

{
  const ua = navigator.userAgent;
  const os = /android/i.test(ua) ? "android" : /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1) ? "ios" : /mac/i.test(ua) ? "mac" : /win/i.test(ua) ? "windows" : /linux|x11|cros/i.test(ua) ? "linux" : "android";
  const NAMES = { android: "Android", ios: "iPhone", mac: "macOS", windows: "Windows", linux: "Linux", "linux-deb": "Linux" };
  const MATCH = { apk: /\.apk$/i, ipa: /\.ipa$/i, exe: /setup\.exe$/i, dmg: /\.dmg$/i, appimage: /\.appimage$/i, deb: /\.deb$/i };
  const mine = $(`.dl[data-os="${os}"]`);
  mine?.classList.add("me");
  if (mine) mine.parentElement.prepend(mine);
  const label = `Download for ${NAMES[os]}`;
  for (const id of ["#hero-dl", "#main-dl"]) $(id).querySelector("span").textContent = label;
  const mb = (n) => (n >= 1e6 ? `${(n / 1048576).toFixed(n > 2e7 ? 0 : 1)} MB` : `${Math.round(n / 1024)} KB`);
  fetch(`https://api.github.com/repos/${REPO}/releases/latest`, { headers: { Accept: "application/vnd.github+json" } })
    .then((r) => (r.ok ? r.json() : Promise.reject(r.status)))
    .then((rel) => {
      const v = rel.tag_name.replace(/^v/, "");
      const when = new Date(rel.published_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
      $$("[data-version]").forEach((el) => (el.textContent = `Version ${v} · ${when}`));
      for (const a of $$(".dl")) {
        const asset = rel.assets.find((x) => MATCH[a.dataset.k].test(x.name));
        if (!asset) continue;
        a.href = asset.browser_download_url;
        a.querySelector(".sz b").textContent = mb(asset.size);
      }
      const k = mine?.dataset.k;
      const asset = k && rel.assets.find((x) => MATCH[k].test(x.name));
      if (asset) {
        $("#main-dl").href = asset.browser_download_url;
        $("#main-dl small").textContent = mb(asset.size);
        $("#hero-dl small").textContent = mb(asset.size);
      }
    })
    .catch(() => {});
  // The hero's button jumps to the list: one tap more, but you see the notes for your device.
}

/* ---- footer wordmark: each letter lifts a little toward the pointer ------------------------- */

{
  const giant = $("#giant");
  const letters = $$("span", giant);
  if (!still && matchMedia("(hover: hover)").matches) {
    giant.addEventListener("pointermove", (e) => {
      for (const l of letters) {
        const r = l.getBoundingClientRect();
        const d = Math.abs(e.clientX - (r.left + r.width / 2));
        const k = clamp(1 - d / 260);
        l.style.transform = `translateY(${-k * 9}%)`;
        l.style.transitionDelay = "0s";
        l.style.transitionDuration = ".5s";
      }
    });
    giant.addEventListener("pointerleave", () => letters.forEach((l) => (l.style.transform = "")));
  }
}

tick();
