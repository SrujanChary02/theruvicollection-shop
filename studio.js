// The Ruvi Collection — Photo studio
// Gives a product photo a new background colour while keeping the jewelry exactly as photographed:
//   • the velvet bust/cloth (dark, colourless) is recoloured, keeping its folds, shading and shadows;
//   • the wall/curtain/marble behind it (light, plain, touching the photo's edge) becomes a soft backdrop;
//   • everything else — gold, stones, pearls — is left untouched.
// Used by the shop manager (admin.js). window.RuviStudio = { COLORS, restyle, suggest }.
(function () {
  "use strict";
  const COLORS = [
    { id: "ivory", name: "Ivory", hex: "#efe7dc" },
    { id: "blush", name: "Blush", hex: "#e6c3bd" },
    { id: "sand", name: "Sand", hex: "#d4bb9c" },
    { id: "sage", name: "Sage", hex: "#a4b39a" },
    { id: "dusty-blue", name: "Dusty blue", hex: "#9fb1c4" },
    { id: "maroon", name: "Maroon", hex: "#5b1d2a" },
    { id: "emerald", name: "Emerald", hex: "#1d4a3c" },
    { id: "navy", name: "Navy", hex: "#1c273f" },
  ];
  const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

  // Per-pixel analysis shared by restyle() and suggest()
  function analyse(d, w, h) {
    const n = w * h, vel = new Float32Array(n), lum = new Float32Array(n), sat = new Float32Array(n);
    let sum = 0, cnt = 0;
    for (let i = 0; i < n; i++) {
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      const L = 0.3 * r + 0.59 * g + 0.11 * b, S = Math.max(r, g, b) - Math.min(r, g, b);
      lum[i] = L; sat[i] = S;
      // velvet: dark-to-mid grey and colourless, including the shiny edges of the bust (fades out
      // smoothly so edges blend); pearls and white stones are brighter than this and stay untouched
      const v = clamp((152 - L) / 34, 0, 1) * clamp((50 - S) / 18, 0, 1);
      vel[i] = v;
      if (v > 0.9) { sum += L; cnt++; }
    }
    const velLum = cnt ? sum / cnt : 40;
    const q = new Int32Array(n);
    const flood = (mark, ok, seeds) => { // 4-neighbour flood fill from seeds through pixels where ok(i)
      let qh = 0, qt = 0;
      for (const s of seeds) if (!mark[s] && ok(s)) { mark[s] = 1; q[qt++] = s; }
      while (qh < qt) {
        const p = q[qh++], x = p % w;
        const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1];
        for (const r of nb) if (r >= 0 && !mark[r] && ok(r)) { mark[r] = 1; q[qt++] = r; }
      }
      return qt;
    };
    const edge = [];
    for (let x = 0; x < w; x++) edge.push(x, n - w + x);
    for (let y = 1; y < h - 1; y++) edge.push(y * w, y * w + w - 1);

    // 1. The bust/cloth = the big patches of velvet (a necklace often splits it into neck and chest)
    const lab = new Int32Array(n), bust = new Uint8Array(n), sizes = [0];
    let bustTotal = 0;
    for (let i = 0; i < n; i++) {
      if (lab[i] || vel[i] <= 0.5) continue;
      const id = sizes.length;
      let qh = 0, qt = 0; lab[i] = id; q[qt++] = i;
      while (qh < qt) {
        const p = q[qh++], x = p % w;
        const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1];
        for (const r of nb) if (r >= 0 && !lab[r] && vel[r] > 0.5) { lab[r] = id; q[qt++] = r; }
      }
      sizes.push(qt);
      if (qt >= n * 0.03) bustTotal += qt;
    }
    for (let i = 0; i < n; i++) if (lab[i] && sizes[lab[i]] >= n * 0.03) bust[i] = 1; // smaller dark bits are curtain pattern
    const wall = new Float32Array(n);
    const isGold = (i) => sat[i] > 95 && lum[i] > 80 && d[i * 4] > d[i * 4 + 2];
    if (bustTotal > n * 0.15) {
      // 2. Behind the bust: on every row, whatever lies left of the bust's leftmost velvet or right of its
      //    rightmost velvet (and rows above the bust) — curtain, marble, the stand's peg, patterned or not.
      //    Everything between the bust's edges (the bust and the jewelry on it) stays.
      const out = new Uint8Array(n);
      for (let y = 0; y < h; y++) {
        let x0 = -1, x1 = -1;
        for (let x = 0; x < w; x++) if (bust[y * w + x]) { if (x0 < 0) x0 = x; x1 = x; }
        for (let x = 0; x < w; x++) if (x0 < 0 || x < x0 || x > x1) out[y * w + x] = 1;
      }
      for (let i = 0; i < n; i++) if (out[i] && isGold(i)) out[i] = 0; // the chain where it crosses the shoulders
      // the stand's clear peg on top of the bust: plain grey bits touching the backdrop near the top
      {
        const top = Math.floor(h * 0.3) * w, peg = (i) => i < top && !out[i] && lum[i] > 125 && sat[i] < 40 && !isGold(i);
        let qh = 0, qt = 0;
        for (let i = 0; i < top; i++) if (out[i]) q[qt++] = i;
        while (qh < qt) {
          const p = q[qh++], x = p % w;
          const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p + w];
          for (const r of nb) if (r >= 0 && peg(r)) { out[r] = 1; q[qt++] = r; }
        }
      }
      // 3. A soft outline (separable box blur)
      const rad = Math.max(1, Math.round(w / 500)), tmp = new Float32Array(n);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let s = 0, c = 0;
        for (let k = -rad; k <= rad; k++) { const xx = x + k; if (xx >= 0 && xx < w) { s += out[y * w + xx]; c++; } }
        tmp[y * w + x] = s / c;
      }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        let s = 0, c = 0;
        for (let k = -rad; k <= rad; k++) { const yy = y + k; if (yy >= 0 && yy < h) { s += tmp[yy * w + x]; c++; } }
        wall[y * w + x] = s / c;
      }
      for (let i = 0; i < n; i++) if (isGold(i) && !lab[i]) wall[i] = Math.min(wall[i], out[i]);
      // 4. Dust and lint on the velvet: tiny specks inside the bust become velvet
      const seen = new Uint8Array(n), maxSpeck = Math.max(4, Math.round(n * 0.00002));
      for (let i = 0; i < n; i++) {
        if (seen[i] || out[i] || bust[i]) continue;
        let qh = 0, qt = 0; seen[i] = 1; q[qt++] = i;
        while (qh < qt) {
          const p = q[qh++], x = p % w;
          const nb = [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, p >= w ? p - w : -1, p < n - w ? p + w : -1];
          for (const r of nb) if (r >= 0 && !seen[r] && !out[r] && !bust[r]) { seen[r] = 1; q[qt++] = r; }
        }
        if (qt <= maxSpeck) for (let k = 0; k < qt; k++) { vel[q[k]] = 1; lum[q[k]] = velLum; }
      }
    } else {
      // No big bust in the photo (e.g. jewelry laid on a cloth): plain wall connected to the edge
      const flat = new Uint8Array(n);
      const count = flood(flat, (i) => vel[i] < 0.5 && sat[i] < 75 && lum[i] > 70, edge);
      if (count >= n * 0.01) for (let i = 0; i < n; i++) wall[i] = flat[i];
    }
    return { vel, lum, sat, wall, velLum };
  }

  // src: a canvas with the photo. Returns a new canvas with the new background colour.
  // Pass the result of prepare(src) as `prep` to make several colours of the same photo quickly.
  function prepare(src) {
    const w = src.width, h = src.height, d = src.getContext("2d").getImageData(0, 0, w, h).data;
    return { d, w, h, A: analyse(d, w, h) };
  }
  function restyle(src, hex, prep) {
    const { d, w, h, A } = prep || prepare(src), n = w * h, T = rgb(hex);
    const darkTarget = 0.3 * T[0] + 0.59 * T[1] + 0.11 * T[2] < 110;
    // backdrop behind the bust: a clearly lighter tint so the bust's shape stands out, with a soft fall-off
    const mixW = darkTarget ? 0.24 : 0.62, B = T.map((c) => c + (255 - c) * mixW);
    const out = new ImageData(new Uint8ClampedArray(d), w, h), o = out.data;
    for (let i = 0; i < n; i++) {
      const y = Math.floor(i / w), k = i * 4;
      const ws = A.wall[i];
      let r = d[k], g = d[k + 1], b = d[k + 2];
      const v = A.vel[i];
      if (v > 0) {
        // velvet keeps its own light and shade: brighter folds stay brighter, shadows stay darker
        // (gentler on light colours, where velvet grain would otherwise look like dust)
        const f = clamp(A.lum[i] / A.velLum, 0.35, 2.2);
        const shade = darkTarget ? 0.45 + 0.55 * f : 0.74 + 0.26 * Math.pow(f, 0.8);
        r += (clamp(T[0] * shade, 0, 255) - r) * v;
        g += (clamp(T[1] * shade, 0, 255) - g) * v;
        b += (clamp(T[2] * shade, 0, 255) - b) * v;
      }
      if (ws > 0) {
        const fall = 1.03 - 0.07 * (y / h);
        r += (clamp(B[0] * fall, 0, 255) - r) * ws;
        g += (clamp(B[1] * fall, 0, 255) - g) * ws;
        b += (clamp(B[2] * fall, 0, 255) - b) * ws;
      }
      o[k] = r; o[k + 1] = g; o[k + 2] = b;
    }
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d").putImageData(out, 0, 0);
    return c;
  }

  // Which colours flatter this piece: looks at the jewelry's stone colours (velvet and wall ignored)
  function suggest(src, prep) {
    const { d, w, h, A } = prep || prepare(src);
    let total = 0, pink = 0, green = 0, blue = 0, white = 0, gold = 0;
    for (let i = 0; i < w * h; i++) {
      if (A.vel[i] > 0.3 || A.wall[i]) continue;
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], S = A.sat[i], L = A.lum[i];
      total++;
      if (L > 185 && S < 45) { white++; continue; }
      if (S < 50) continue;
      const max = Math.max(r, g, b);
      let hue;
      if (max === r) hue = ((g - b) / S) * 60; else if (max === g) hue = (2 + (b - r) / S) * 60; else hue = (4 + (r - g) / S) * 60;
      if (hue < 0) hue += 360;
      if (hue >= 28 && hue <= 60) gold++;
      else if (hue > 300 || hue < 18) pink++;
      else if (hue >= 80 && hue <= 175) green++;
      else if (hue >= 185 && hue <= 260) blue++;
    }
    const share = (x) => (total ? x / total : 0);
    if (share(blue) > 0.01) return ["ivory", "blush", "sand"];
    // pink + green stones (kemp / temple style): classic on ivory or emerald
    if (share(green) > 0.004 && share(pink) > 0.006) return ["ivory", "emerald", "sand"];
    if (share(pink) > 0.008) return ["sage", "ivory", "navy"];
    if (share(green) > 0.008) return ["blush", "maroon", "ivory"];
    if (share(white) > 0.06) return ["maroon", "navy", "emerald"];
    return ["maroon", "emerald", "blush"];
  }

  // Photo adjustments. o = { brightness, contrast, warmth, colour } each -50..50, sharpness 0..100.
  // With `prep` (prepare() of the ORIGINAL photo, same size) the jewelry gets the full change and the
  // velvet/backdrop only a quarter of it, so a chosen background colour stays true.
  function adjust(src, o = {}, prep) {
    const A = prep && prep.A;
    const w = src.width, h = src.height, n = w * h;
    const d = src.getContext("2d").getImageData(0, 0, w, h).data;
    const out = new ImageData(w, h), q = out.data;
    const br = 1 + (o.brightness || 0) / 100, ct = 1 + (o.contrast || 0) / 100;
    const wm = (o.warmth || 0) * 0.5, st = 1 + (o.colour || 0) / 100, sh = ((o.sharpness || 0) / 100) * 1.6;
    // sharpening: push each pixel away from a 3×3 blur of its neighbours (separable box blur)
    let blur = null;
    if (sh > 0) {
      const tmp = new Float32Array(n * 3);
      blur = new Float32Array(n * 3);
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = y * w + Math.max(0, x - 1), b = y * w + x, c = y * w + Math.min(w - 1, x + 1);
        for (let k = 0; k < 3; k++) tmp[b * 3 + k] = (d[a * 4 + k] + d[b * 4 + k] + d[c * 4 + k]) / 3;
      }
      for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
        const a = Math.max(0, y - 1) * w + x, b = y * w + x, c = Math.min(h - 1, y + 1) * w + x;
        for (let k = 0; k < 3; k++) blur[b * 3 + k] = (tmp[a * 3 + k] + tmp[b * 3 + k] + tmp[c * 3 + k]) / 3;
      }
    }
    for (let i = 0; i < n; i++) {
      const r0 = d[i * 4], g0 = d[i * 4 + 1], b0 = d[i * 4 + 2];
      let r = r0, g = g0, b = b0;
      if (blur) { r += (r - blur[i * 3]) * sh; g += (g - blur[i * 3 + 1]) * sh; b += (b - blur[i * 3 + 2]) * sh; }
      r *= br; g *= br; b *= br;
      r = (r - 128) * ct + 128; g = (g - 128) * ct + 128; b = (b - 128) * ct + 128;
      const L = 0.3 * r + 0.59 * g + 0.11 * b;
      r = L + (r - L) * st; g = L + (g - L) * st; b = L + (b - L) * st;
      r += wm; b -= wm;
      if (A) { // background gets a quarter of the change
        const k = 1 - 0.75 * Math.max(A.vel[i], A.wall[i]);
        r = r0 + (r - r0) * k; g = g0 + (g - g0) * k; b = b0 + (b - b0) * k;
      }
      q[i * 4] = r; q[i * 4 + 1] = g; q[i * 4 + 2] = b; q[i * 4 + 3] = d[i * 4 + 3];
    }
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    c.getContext("2d").putImageData(out, 0, 0);
    return c;
  }

  // One-tap improvement for jewelry: bright highlights, a little more contrast and colour,
  // gold neither brassy nor pale, and crisp detail. Returns settings for adjust().
  function auto(src) {
    const { d, w, h, A } = prepare(src);
    const hist = new Uint32Array(256);
    let count = 0, goldWarm = 0, goldCount = 0;
    for (let i = 0; i < w * h; i++) {
      if (A.vel[i] > 0.3 || A.wall[i]) continue;
      hist[Math.min(255, Math.round(A.lum[i]))]++; count++;
      const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2];
      if (A.sat[i] > 50 && r >= g && g > b) { goldWarm += r - b; goldCount++; }
    }
    let p97 = 255;
    for (let v = 255, seen = 0; v >= 0 && count; v--) { seen += hist[v]; if (seen >= count * 0.03) { p97 = v; break; } }
    const warm = goldCount ? goldWarm / goldCount : 100;
    return {
      brightness: clamp(Math.round((236 / Math.max(90, p97) - 1) * 100), -15, 20),
      contrast: 10,
      warmth: warm > 140 ? -8 : warm < 75 ? 8 : 0,
      colour: 12,
      sharpness: 35,
    };
  }

  window.RuviStudio = { COLORS, prepare, restyle, suggest, adjust, auto };
})();
