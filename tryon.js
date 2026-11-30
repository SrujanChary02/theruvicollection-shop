// The Ruvi Collection — "Try it on"
// Shows a piece on the shopper with their camera (live) or a photo: earrings and necklaces follow the
// face, rings and bracelets follow the hand. Face/hand tracking (Google MediaPipe) runs inside the
// browser, so the camera picture and photos never leave the shopper's phone.
// Loaded only when someone taps "Try it on" — app.js calls RuviTryOn.open(product, button).
// A product needs `tryOn`: a picture of the piece with a see-through background (made in the shop manager).
(function () {
  "use strict";
  const MP = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21";
  const MODEL = {
    face: "https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task",
    hand: "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  };
  const TIP = {
    earrings: "Face the camera and tuck your hair behind your ears.",
    necklace: "Hold the phone a little further away so your neck shows.",
    ring: "Hold up the back of your hand with your fingers spread.",
    bracelet: "Hold up the back of your hand so your wrist shows.",
  };
  // Which kind of try-on a category gets (custom names like "Jhumkas" or "Bangles" work too)
  function typeOf(category) {
    const c = String(category || "").toLowerCase();
    if (/ear|jhumk|stud|hoop|bali/.test(c)) return "earrings";
    if (/neck|chain|pendant|choker|haram|mala|locket|mangal|sutra/.test(c)) return "necklace";
    if (/brace|bangle|kada|cuff|wrist/.test(c)) return "bracelet";
    if (/ring/.test(c)) return "ring";
    return null;
  }
  const trackerFor = (type) => (type === "ring" || type === "bracelet" ? "hand" : "face");

  // ---------- small helpers ----------
  const $ = (s, el = document) => el.querySelector(s);
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);
  // Load cross-origin pictures with CORS so the "Save picture" canvas isn't locked.
  // (The extra query keeps the browser from reusing a copy it cached without CORS.)
  function loadImage(src) {
    return new Promise((ok, fail) => {
      const img = new Image();
      if (/^https?:/.test(src) && !src.startsWith(location.origin)) {
        img.crossOrigin = "anonymous";
        src += (src.includes("?") ? "&" : "?") + "tryon";
      }
      img.onload = () => ok(img);
      img.onerror = () => fail(new Error("Couldn't load the picture of this piece."));
      img.src = src;
    });
  }
  function toCanvas(src, w = src.naturalWidth || src.width, h = src.naturalHeight || src.height) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d").drawImage(src, 0, 0, w, h);
    return c;
  }
  // Open a photo the way the phone shows it (an <img> applies the photo's rotation; Safari's
  // createImageBitmap doesn't, which turned iPhone photos sideways)
  function fileImage(file) {
    return new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img);
      img.onerror = () => { URL.revokeObjectURL(img.src); fail(new Error("bad photo")); };
      img.src = URL.createObjectURL(file);
    });
  }
  // Crop away see-through edges
  function trim(c) {
    const { width: w, height: h } = c, d = c.getContext("2d").getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (d[(y * w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    }
    if (x1 < 0) return c;
    const out = document.createElement("canvas");
    out.width = x1 - x0 + 1; out.height = y1 - y0 + 1;
    out.getContext("2d").drawImage(c, -x0, -y0);
    return out;
  }
  // A photo of a pair of earrings side by side → two single earrings (split at the emptiest column)
  function splitPair(c) {
    const { width: w, height: h } = c;
    if (w < h * 1.1) return null;
    const d = c.getContext("2d").getImageData(0, 0, w, h).data, col = new Float64Array(w);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) col[x] += d[(y * w + x) * 4 + 3];
    let best = -1, min = Infinity;
    for (let x = Math.floor(w * 0.3); x < w * 0.7; x++) if (col[x] < min) { min = col[x]; best = x; }
    if (best < 0 || min > Math.max(...col) * 0.04) return null;
    const half = (x0, x1) => {
      const o = document.createElement("canvas");
      o.width = x1 - x0; o.height = h;
      o.getContext("2d").drawImage(c, -x0, 0);
      return trim(o);
    };
    return [half(0, best), half(best, w)];
  }

  // ---------- MediaPipe (loaded on first use) ----------
  let vision = null;
  const trackers = {};
  async function getTracker(which, mode) {
    if (!vision) {
      const mod = await import(`${MP}/vision_bundle.mjs`);
      vision = { mod, files: await mod.FilesetResolver.forVisionTasks(`${MP}/wasm`) };
    }
    if (!trackers[which]) {
      const { mod, files } = vision;
      const make = (delegate) => which === "face"
        ? mod.FaceLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL.face, delegate }, runningMode: mode, numFaces: 1 })
        : mod.HandLandmarker.createFromOptions(files, { baseOptions: { modelAssetPath: MODEL.hand, delegate }, runningMode: mode, numHands: 1 });
      trackers[which] = await make("GPU").catch(() => make("CPU"));
      trackers[which].mode = mode;
    }
    const t = trackers[which];
    if (t.mode !== mode) { await t.setOptions({ runningMode: mode }); t.mode = mode; }
    return t;
  }

  // ---------- where each piece goes ----------
  // Necklace: its top (where the chain goes round the neck) sits this far below the chin, in face heights,
  // and it's this wide, in face widths
  const NECK = { drop: 0.1, width: 1.0 };
  // Returns a list of {img, x, y, w, angle, anchor} in source-picture pixels.
  // anchor "top" = the top-middle of the picture sits on (x, y) (earrings, necklaces); otherwise its centre does.
  function place(type, lm, W, H, view) {
    const P = (i) => ({ x: lm[i].x * W, y: lm[i].y * H });
    const k = view.scale, out = [];
    if (trackerFor(type) === "face") {
      const L = P(234), R = P(454), chin = P(152), top = P(10), nose = P(1);
      const fw = dist(L, R), fh = dist(top, chin), roll = Math.atan2(R.y - L.y, R.x - L.x);
      const across = { x: Math.cos(roll), y: Math.sin(roll) }, down = { x: -Math.sin(roll), y: Math.cos(roll) };
      const move = (p, a, d) => ({ x: p.x + across.x * a + down.x * d, y: p.y + across.y * a + down.y * d });
      if (type === "earrings") {
        // ear lobes: just outside the face outline, a little below the nose
        const dl = Math.abs(nose.x - L.x), dr = Math.abs(R.x - nose.x), turn = dl / Math.max(1, dl + dr);
        const h = fw * 0.24 * k, oy = view.dy * fw, spread = view.dx * fw;
        const left = move(lerp(P(93), P(132), 0.35), -fw * 0.05 - spread, oy);
        const right = move(lerp(P(323), P(361), 0.35), fw * 0.05 + spread, oy);
        // hide an earring when the head is turned so that ear is out of sight
        if (turn > 0.22) out.push({ side: 0, x: left.x, y: left.y, h, angle: roll * 0.3, anchor: "top" });
        if (turn < 0.78) out.push({ side: 1, x: right.x, y: right.y, h, angle: roll * 0.3, anchor: "top" });
      } else {
        // necklace: hangs from the base of the neck, below the chin
        const at = move(chin, view.dx * fw, fh * NECK.drop + view.dy * fw);
        out.push({ side: 0, x: at.x, y: at.y, w: fw * NECK.width * k, angle: roll * 0.5, anchor: "top" });
      }
      return { pieces: out, unit: fw };
    }
    const palm = dist(P(5), P(17)) || 1;
    if (type === "ring") {
      const a = P(13), b = P(14); // ring finger, between knuckle and middle joint
      const at = lerp(a, b, 0.42);
      out.push({ side: 0, x: at.x + view.dx * palm, y: at.y + view.dy * palm, w: palm * 0.36 * k, angle: Math.atan2(b.y - a.y, b.x - a.x) + Math.PI / 2, anchor: "center" });
    } else {
      const wrist = P(0), mid = P(9), d = dist(wrist, mid) || 1;
      const arm = { x: (wrist.x - mid.x) / d, y: (wrist.y - mid.y) / d };
      out.push({ side: 0, x: wrist.x + arm.x * palm * 0.15 + view.dx * palm, y: wrist.y + arm.y * palm * 0.15 + view.dy * palm,
        w: palm * 1.2 * k, angle: Math.atan2(-arm.y, -arm.x) + Math.PI / 2, anchor: "center" });
    }
    return { pieces: out, unit: palm };
  }

  // ---------- the try-on window ----------
  let ui = null, state = null;
  function build() {
    ui = document.createElement("div");
    ui.className = "tryon";
    ui.hidden = true;
    ui.innerHTML = `
      <div class="tryon-card" role="dialog" aria-modal="true" aria-labelledby="tryon-title">
        <div class="tryon-head">
          <div><p class="eyebrow">Try it on</p><h3 id="tryon-title"></h3></div>
          <button type="button" class="modal-close" data-t="close" aria-label="Close try-on">×</button>
        </div>
        <div class="tryon-stage">
          <canvas class="tryon-canvas" hidden></canvas>
          <video class="tryon-video" playsinline muted autoplay hidden></video>
          <div class="tryon-start">
            <span class="tryon-piece"><img alt="" /></span>
            <p class="tryon-lead">See how it looks on you.</p>
            <div class="tryon-choices">
              <button type="button" class="btn btn-dark" data-t="camera">Use my camera</button>
              <label class="btn btn-line">Use a photo<input type="file" accept="image/*" data-t="file" hidden /></label>
            </div>
            <p class="tryon-private">Your camera and photos stay on your phone — nothing is recorded or uploaded.</p>
          </div>
          <p class="tryon-msg" role="status" aria-live="polite"></p>
        </div>
        <div class="tryon-tools" hidden>
          <label class="tryon-size">Size <input type="range" min="50" max="200" value="100" data-t="size" aria-label="Jewelry size" /></label>
          <div class="tryon-btns">
            <button type="button" class="btn btn-line btn-sm" data-t="reset">Reset</button>
            <button type="button" class="btn btn-line btn-sm" data-t="flip" hidden>Flip camera</button>
            <button type="button" class="btn btn-line btn-sm" data-t="switch"></button>
            <button type="button" class="btn btn-dark btn-sm" data-t="snap">Save picture</button>
          </div>
          <p class="tryon-tip"></p>
        </div>
      </div>`;
    document.body.appendChild(ui);
    ui.addEventListener("click", onClick);
    ui.addEventListener("change", onChange);
    ui.addEventListener("input", (e) => { if (e.target.dataset.t === "size") { state.view.scale = e.target.value / 100; redraw(); } });
    const cv = $(".tryon-canvas", ui);
    cv.addEventListener("pointerdown", dragStart);
    cv.addEventListener("pointermove", dragMove);
    cv.addEventListener("pointerup", dragEnd);
    cv.addEventListener("pointercancel", dragEnd);
    ui.addEventListener("click", (e) => { if (e.target === ui) close(); });
    // Escape closes the try-on only (not the product window behind it); Tab stays inside
    window.addEventListener("keydown", (e) => {
      if (!state) return;
      if (e.key === "Escape") { e.stopImmediatePropagation(); e.preventDefault(); close(); }
      if (e.key === "Tab") {
        e.stopImmediatePropagation();
        const f = [...ui.querySelectorAll("button, input, label.btn")].filter((x) => !x.closest("[hidden]") && x.getClientRects().length && !(x.tagName === "INPUT" && x.type === "file"));
        if (!f.length) return;
        const i = f.indexOf(document.activeElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); f[f.length - 1].focus(); }
        else if (!e.shiftKey && i === f.length - 1) { e.preventDefault(); f[0].focus(); }
      }
    }, true);
  }
  const msg = (t) => { $(".tryon-msg", ui).textContent = t || ""; };

  async function open(product, opener) {
    const type = typeOf(product.category);
    if (!type || !product.tryOn) return;
    if (!ui) build();
    state = { product, type, opener, source: null, facing: trackerFor(type) === "hand" ? "environment" : "user",
      view: { scale: 1, dx: 0, dy: 0 }, art: null, frame: null, result: null, stream: null, raf: 0, last: -1, smooth: null };
    $("#tryon-title", ui).textContent = product.name;
    $(".tryon-piece img", ui).src = product.tryOn;
    $(".tryon-tip", ui).textContent = `${TIP[type]} Drag the jewelry to move it.`;
    $("[data-t=size]", ui).value = 100;
    showStart(true);
    msg("");
    ui.hidden = false;
    $("[data-t=camera]", ui).focus();
    // start loading the picture of the piece and the tracker straight away
    state.ready = (async () => {
      const img = await loadImage(product.tryOn);
      const c = trim(toCanvas(img));
      state.art = type === "earrings" ? (splitPair(c) || [c, mirror(c)]) : [c];
    })();
    state.ready.catch(() => {});
    getTracker(trackerFor(type), "VIDEO").catch(() => {});
  }
  function mirror(c) {
    const o = document.createElement("canvas");
    o.width = c.width; o.height = c.height;
    const x = o.getContext("2d"); x.translate(c.width, 0); x.scale(-1, 1); x.drawImage(c, 0, 0);
    return o;
  }
  function showStart(on) {
    $(".tryon-start", ui).hidden = !on;
    $(".tryon-canvas", ui).hidden = on;
    $(".tryon-tools", ui).hidden = on;
  }
  function stopCamera() {
    if (!state) return;
    cancelAnimationFrame(state.raf);
    if (state.stream) state.stream.getTracks().forEach((t) => t.stop());
    state.stream = null;
    const v = $(".tryon-video", ui); v.srcObject = null;
  }
  function close() {
    if (!state) return;
    stopCamera();
    const opener = state.opener;
    state = null;
    ui.hidden = true;
    if (opener && document.contains(opener)) opener.focus();
  }

  async function startCamera() {
    const s = state;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      msg("This browser can't use the camera here — tap “Use a photo” instead."); return;
    }
    msg("Starting the camera…");
    const upright = innerHeight > innerWidth;
    stopCamera();
    try {
      s.stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: s.facing, width: { ideal: upright ? 720 : 1280 }, height: { ideal: upright ? 1280 : 720 } } });
    } catch (e) {
      msg(e && e.name === "NotAllowedError"
        ? "The camera is blocked. Allow it in your browser's settings, or tap “Use a photo” instead."
        : "Couldn't start the camera — tap “Use a photo” instead.");
      return;
    }
    if (state !== s) { s.stream.getTracks().forEach((t) => t.stop()); return; }
    const v = $(".tryon-video", ui);
    v.srcObject = s.stream;
    await v.play().catch(() => {});
    s.source = "camera";
    s.smooth = null;
    showStart(false);
    $("[data-t=switch]", ui).textContent = "Use a photo";
    navigator.mediaDevices.enumerateDevices().then((d) => {
      $("[data-t=flip]", ui).hidden = d.filter((x) => x.kind === "videoinput").length < 2;
    }).catch(() => {});
    msg("Getting the try-on ready…");
    try { await Promise.all([s.ready, getTracker(trackerFor(s.type), "VIDEO")]); }
    catch (e) { msg(e.message || "Couldn't start the try-on. Please try again."); return; }
    if (state !== s || s.source !== "camera") return;
    msg("");
    const loop = () => {
      if (state !== s || s.source !== "camera") return;
      s.raf = requestAnimationFrame(loop);
      if (v.readyState < 2 || !v.videoWidth) return;
      const now = performance.now();
      if (now > s.last) {
        s.last = now;
        const t = trackers[trackerFor(s.type)];
        try {
          const r = trackerFor(s.type) === "face" ? t.detectForVideo(v, now).faceLandmarks : t.detectForVideo(v, now).landmarks;
          s.result = r && r[0] ? r[0] : null;
        } catch { s.result = null; }
      }
      s.frame = v;
      draw();
    };
    loop();
  }

  async function usePhoto(file) {
    const s = state;
    stopCamera();
    msg("Getting the try-on ready…");
    let img;
    try { img = await fileImage(file); }
    catch { msg("Couldn't open that photo — try a JPG or PNG."); return; }
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = toCanvas(img, Math.round(img.naturalWidth * k), Math.round(img.naturalHeight * k));
    URL.revokeObjectURL(img.src);
    s.source = "photo";
    s.frame = c;
    s.smooth = null;
    showStart(false);
    $("[data-t=flip]", ui).hidden = true;
    $("[data-t=switch]", ui).textContent = "Use my camera";
    try {
      await s.ready;
      const t = await getTracker(trackerFor(s.type), "IMAGE");
      const r = trackerFor(s.type) === "face" ? t.detect(c).faceLandmarks : t.detect(c).landmarks;
      s.result = r && r[0] ? r[0] : null;
    } catch (e) { msg(e.message || "Couldn't start the try-on. Please try again."); return; }
    if (state !== s) return;
    draw();
  }

  // ---------- drawing ----------
  function smooth(s, list) {
    // steady the jewelry between camera frames (photos don't need it)
    if (s.source !== "camera" || !s.smooth || s.smooth.length !== list.length) { s.smooth = list.map((p) => ({ ...p })); return s.smooth; }
    const a = 0.45;
    list.forEach((p, i) => {
      const q = s.smooth[i];
      for (const key of ["x", "y", "w", "h"]) if (p[key] != null) q[key] += (p[key] - q[key]) * a;
      let d = p.angle - q.angle; d = Math.atan2(Math.sin(d), Math.cos(d)); q.angle += d * a;
    });
    return s.smooth;
  }
  function draw() {
    const s = state, src = s && s.frame;
    if (!src) return;
    const cv = $(".tryon-canvas", ui), ctx = cv.getContext("2d");
    const W = src.videoWidth || src.width, H = src.videoHeight || src.height;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    const mirrored = s.source === "camera" && s.facing === "user";
    ctx.save();
    if (mirrored) { ctx.translate(W, 0); ctx.scale(-1, 1); }
    ctx.drawImage(src, 0, 0, W, H);
    ctx.restore();
    if (!s.result || !s.art) {
      const face = trackerFor(s.type) === "face";
      if (s.art) msg(s.source === "photo"
        ? `Couldn't find ${face ? "a face" : "a hand"} in this photo — try a clear, well-lit one${face ? " facing the camera" : ""}.`
        : face ? "Can't see a face yet — face the camera in good light." : "Can't see a hand yet — hold up the back of your hand.");
      s.unit = 0;
      return;
    }
    msg("");
    const { pieces, unit } = place(s.type, s.result, W, H, s.view);
    s.unit = unit;
    const list = smooth(s, pieces);
    const low = list.some((p) => {
      const a = s.art[0], h = p.h != null ? p.h : p.w * (a.height / a.width);
      return (p.anchor === "top" ? p.y + h * 0.8 : p.y + h * 0.3) > H;
    });
    if (low) msg(s.source === "camera" ? "Hold the phone a little further away so your neck shows." : "This photo doesn't show enough of your neck — try one taken from a little further away.");
    list.forEach((q) => {
      const p = { ...q, x: mirrored ? W - q.x : q.x, angle: mirrored ? -q.angle : q.angle };
      // earrings: the left earring of the pair photo goes on the ear shown on the left of the screen
      const onLeft = (p.side === 0) !== mirrored;
      const art = (s.type === "earrings" && s.art[onLeft ? 0 : 1]) || s.art[0];
      const w = p.w != null ? p.w : p.h * (art.width / art.height), h = p.h != null ? p.h : p.w * (art.height / art.width);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(p.angle);
      ctx.shadowColor = "rgba(0,0,0,.28)"; ctx.shadowBlur = Math.max(2, w * 0.04); ctx.shadowOffsetY = Math.max(1, w * 0.015);
      ctx.drawImage(art, -w / 2, p.anchor === "top" ? 0 : -h / 2, w, h);
      ctx.restore();
    });
  }
  const redraw = () => { if (state && state.source === "photo") draw(); };

  // drag the jewelry to fine-tune where it sits (stored relative to face/hand size, so it follows)
  let drag = null;
  function dragStart(e) {
    if (!state || !state.unit) return;
    const cv = e.currentTarget;
    try { cv.setPointerCapture(e.pointerId); } catch {}
    drag = { x: e.clientX, y: e.clientY, rightHalf: e.clientX - cv.getBoundingClientRect().left > cv.clientWidth / 2 };
  }
  function dragMove(e) {
    if (!drag || !state || !state.unit) return;
    const cv = e.currentTarget, k = cv.width / cv.clientWidth / state.unit;
    const sx = (e.clientX - drag.x) * k, dy = (e.clientY - drag.y) * k; // as seen on screen
    drag.x = e.clientX; drag.y = e.clientY;
    const mirrored = state.source === "camera" && state.facing === "user";
    // earrings: dragging sideways moves the pair apart / together; anything else just moves
    const dx = state.type === "earrings" ? (drag.rightHalf ? sx : -sx) : mirrored ? -sx : sx;
    state.view.dx = Math.max(-1, Math.min(1, state.view.dx + dx));
    state.view.dy = Math.max(-1, Math.min(1.5, state.view.dy + dy));
    state.smooth = null;
    redraw();
  }
  function dragEnd() { drag = null; }

  function snap() {
    const cv = $(".tryon-canvas", ui);
    const name = "ruvi-try-on.png";
    try {
      cv.toBlob(async (blob) => {
        if (!blob) return msg("Couldn't save the picture.");
        const file = new File([blob], name, { type: "image/png" });
        if (navigator.canShare && navigator.canShare({ files: [file] })) {
          try { await navigator.share({ files: [file], title: state ? state.product.name : "The Ruvi Collection" }); return; } catch (e) { if (e && e.name === "AbortError") return; }
        }
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob); a.download = name;
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      }, "image/png");
    } catch { msg("Couldn't save the picture."); }
  }

  function onClick(e) {
    const b = e.target.closest("[data-t]");
    if (!b || !state) return;
    const t = b.dataset.t;
    if (t === "close") close();
    else if (t === "camera") startCamera();
    else if (t === "reset") { state.view = { scale: 1, dx: 0, dy: 0 }; $("[data-t=size]", ui).value = 100; state.smooth = null; redraw(); }
    else if (t === "flip") { state.facing = state.facing === "user" ? "environment" : "user"; startCamera(); }
    else if (t === "switch") {
      if (state.source === "camera") $("[data-t=file]", ui).click();
      else startCamera();
    }
    else if (t === "snap") snap();
  }
  function onChange(e) {
    if (e.target.dataset.t !== "file" || !state) return;
    const f = e.target.files[0];
    e.target.value = "";
    if (f) usePhoto(f);
  }

  window.RuviTryOn = { open, close, typeOf, supports: (p) => !!(p && p.tryOn && typeOf(p.category)) };
})();
