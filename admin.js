// ===== The Ruvi Collection — shop manager (owner only) =====
(async function () {
  const A = window.TLLAuth, S = window.STORE || {};
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const root = $("#admin-root");
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => (S.currency || "₹") + Number(n || 0).toLocaleString("en-IN");
  let toastTimer;
  const toast = (t) => { const el = $("#toast"); el.textContent = t; el.hidden = false; clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 3000); };

  if (!A || !A.enabled) {
    root.innerHTML = `<div class="admin-card"><h1>Shop manager</h1><p class="muted">Sign-in isn't set up yet. Once the AWS backend is deployed (see README), this page lets you manage products and orders.</p></div>`;
    return;
  }
  await A.ready;
  const user = A.user();
  if (!user) {
    root.innerHTML = `<div class="admin-card"><h1>Shop manager</h1><p class="muted">Sign in with the owner account to manage products and orders.</p>
      <div class="acct-actions" style="width:100%;max-width:320px">${A.providerButtons()}
      <button type="button" class="btn btn-dark btn-block" id="signin">Sign in with email</button></div></div>`;
    $("#signin").onclick = () => A.signIn();
    return;
  }
  $("#signout").hidden = false;
  $("#signout").onclick = () => A.signOut();
  if (!user.admin) {
    root.innerHTML = `<div class="admin-card"><h1>Shop manager</h1><p>You're signed in as <strong>${esc(user.email)}</strong>, but this account doesn't have owner access.</p>
      <p class="muted">The developer can give it access with <code>bash aws/make-owner.sh ${esc(user.email)}</code>, then sign out and back in.</p></div>`;
    return;
  }

  // ---------- layout ----------
  root.innerHTML = `
    <div class="admin-top">
      <div><p class="eyebrow">Shop manager</p><h1>Hello, owner</h1></div>
      <p class="admin-save" id="save-status" aria-live="polite"></p>
    </div>
    <div class="admin-tabs" role="tablist">
      <button type="button" role="tab" aria-selected="true" data-tab="products">Products</button>
      <button type="button" role="tab" aria-selected="false" data-tab="orders">Orders</button>
    </div>
    <section id="tab-products"></section>
    <section id="tab-orders" hidden></section>`;
  $$(".admin-tabs [data-tab]").forEach((b) => b.addEventListener("click", () => {
    $$(".admin-tabs [data-tab]").forEach((x) => x.setAttribute("aria-selected", x === b));
    $("#tab-products").hidden = b.dataset.tab !== "products";
    $("#tab-orders").hidden = b.dataset.tab !== "orders";
    if (b.dataset.tab === "orders") loadOrders();
  }));

  // ---------- products ----------
  let products = [];
  let loaded = false;
  const PH = '<span class="ph admin-ph">♢</span>';

  async function loadProducts() {
    try { products = (await A.api("/admin/products")).products || []; loaded = true; }
    catch (e) { $("#tab-products").innerHTML = `<p class="acct-status">Couldn't load products: ${esc(e.message)}</p>`; return; }
    renderProducts();
  }
  function renderProducts() {
    const el = $("#tab-products");
    const banner = products.length ? "" : `
      <div class="admin-note">
        <p><strong>No products yet.</strong> Tap “+ Add product” to add your first piece.
        (Every save is backed up, so a lost list can be brought back — just ask.)</p>
      </div>`;
    el.innerHTML = `${banner}
      <div class="admin-bar">
        <button type="button" class="btn btn-dark" id="add">+ Add product</button>
        <span class="muted small">${products.length} product${products.length === 1 ? "" : "s"} · changes save automatically</span>
      </div>
      <ul class="admin-list">${products.map((p, i) => `
        <li class="admin-item">
          <span class="admin-thumb">${p.images && p.images[0] ? `<img src="${esc(p.images[0])}" alt="" loading="lazy" />` : PH}</span>
          <span class="admin-info">
            <strong>${esc(p.name)}</strong>
            <span class="muted small">${p.code ? `<b>${esc(privateCode(p.code, p.cost))}</b> · ` : ""}${esc(p.category)} · ${money(p.price)}${p.oldPrice ? ` <s>${money(p.oldPrice)}</s>` : ""} · ${(p.images || []).length} photo${(p.images || []).length === 1 ? "" : "s"}</span>
            <span class="admin-flags">
              <label class="check small"><input type="checkbox" data-flag="isNew" data-i="${i}" ${p.isNew ? "checked" : ""} /> New</label>
              <label class="check small"><input type="checkbox" data-flag="soldOut" data-i="${i}" ${p.soldOut ? "checked" : ""} /> Sold out</label>
            </span>
          </span>
          <span class="admin-actions">
            <button type="button" class="icon-mini" data-move="-1" data-i="${i}" aria-label="Move ${esc(p.name)} up" ${i === 0 ? "disabled" : ""}>↑</button>
            <button type="button" class="icon-mini" data-move="1" data-i="${i}" aria-label="Move ${esc(p.name)} down" ${i === products.length - 1 ? "disabled" : ""}>↓</button>
            ${(p.images || []).length ? `<button type="button" class="btn btn-line btn-sm" data-studio="${i}">Photo studio</button>` : ""}
            ${canTryOn(p) ? `<button type="button" class="btn btn-line btn-sm" data-try="${i}">Try on</button>` : ""}
            <button type="button" class="btn btn-line btn-sm" data-edit="${i}">Edit</button>
            <button type="button" class="link-btn small" data-delete="${i}">Delete</button>
          </span>
        </li>`).join("")}</ul>`;
    $("#cat-list").innerHTML = [...new Set(["Earrings", "Necklaces", "Rings", "Bracelets", "Anklets", "Gift Sets", ...products.map((p) => p.category)])]
      .map((c) => `<option value="${esc(c)}">`).join("");
  }

  let saveTimer;
  function save(now = false) {
    $("#save-status").textContent = "Saving…";
    clearTimeout(saveTimer);
    const run = async () => {
      try {
        await A.api("/admin/products", { method: "PUT", body: { products } });
        $("#save-status").textContent = "All changes saved ✓ — live on the shop within a minute";
      } catch (e) { $("#save-status").textContent = "Not saved: " + e.message; }
    };
    if (now) return run();
    saveTimer = setTimeout(run, 600);
  }

  // "Try on" — the same try-on customers get (tryon.js, loaded on first use)
  const canTryOn = (p) => !!p.tryOn && /ear|jhumk|stud|hoop|bali|neck|chain|pendant|choker|haram|mala|locket|mangal|sutra|brace|bangle|kada|cuff|wrist|ring/i.test(p.category || "");
  let tryOnScript = null;
  const loadTryOn = () => tryOnScript || (tryOnScript = new Promise((done, fail) => {
    const s = document.createElement("script");
    s.src = "tryon.js";
    s.onload = done;
    s.onerror = () => { tryOnScript = null; fail(new Error("Couldn't load the try-on. Please check your connection.")); };
    document.head.appendChild(s);
  }));
  const openTryOn = (p, btn) => loadTryOn().then(() => window.RuviTryOn.open(p, btn)).catch((err) => toast(err.message));

  $("#tab-products").addEventListener("click", (e) => {
    const t = e.target;
    if (t.closest("#add")) return openEditor(-1);
    const tr = t.closest("[data-try]");
    if (tr) return openTryOn(products[Number(tr.dataset.try)], tr);
    const so = t.closest("[data-studio]");
    if (so) { openEditor(Number(so.dataset.studio)); $("#studio-open").click(); return; }
    const ed = t.closest("[data-edit]");
    if (ed) return openEditor(Number(ed.dataset.edit));
    const del = t.closest("[data-delete]");
    if (del) {
      const p = products[Number(del.dataset.delete)];
      if (confirm(`Delete “${p.name}” from the shop? This can't be undone.`)) { products.splice(Number(del.dataset.delete), 1); renderProducts(); save(); }
      return;
    }
    const mv = t.closest("[data-move]");
    if (mv) {
      const i = Number(mv.dataset.i), j = i + Number(mv.dataset.move);
      [products[i], products[j]] = [products[j], products[i]];
      renderProducts(); save();
    }
  });
  $("#tab-products").addEventListener("change", (e) => {
    const f = e.target.closest("[data-flag]");
    if (!f) return;
    products[Number(f.dataset.i)][f.dataset.flag] = f.checked;
    save();
  });

  // ---------- item numbers: category code + category number + running number (MS0101, CH0201…) ----------
  const CODE_PREFIX = [[/mangal|sutra/, "MS01"], [/chain|neck|haram|mala|pendant|choker|locket/, "CH02"], [/brace|bangle|kada|cuff/, "BR03"],
    [/ear|jhumk|stud|hoop|bali/, "ER04"], [/ring/, "RG05"], [/anklet|payal/, "AN06"], [/gift|set/, "GS07"]];
  function nextCode(category, exceptIndex) {
    const c = String(category || "").toLowerCase(), hit = CODE_PREFIX.find(([re]) => re.test(c));
    if (!hit) return "";
    const pre = hit[1];
    const used = products.filter((_, i) => i !== exceptIndex).map((p) => p.code || "")
      .filter((x) => x.startsWith(pre)).map((x) => parseInt(x.slice(pre.length), 10) || 0);
    return pre + String(Math.max(0, ...used) + 1).padStart(2, "0");
  }
  // The owner's own code puts what they paid after the letters: MS0111 + ₹36 → MS360111 (customers see MS0111)
  const privateCode = (code, cost) => (code && cost != null && cost !== "" ? code.slice(0, 2) + Math.round(Number(cost)) + code.slice(2) : code || "");
  function showPrivateCode() {
    const f = $("#editor-form"), c = privateCode(f.code.value.trim().toUpperCase(), f.cost.value);
    $("#private-code").textContent = c && f.cost.value !== "" ? `Your item code (with cost): ${c} · customers see ${f.code.value.trim().toUpperCase()}` : "";
  }
  let codeAuto = true; // the number follows the category until the owner types their own
  $("#editor-form").addEventListener("input", (e) => {
    const f = $("#editor-form");
    if (e.target.name === "code") codeAuto = !e.target.value.trim();
    if (e.target.name === "category" && codeAuto) f.code.value = nextCode(f.category.value, editIndex);
    if (["code", "cost", "category"].includes(e.target.name)) showPrivateCode();
  });

  // ---------- product editor ----------
  const editor = $("#editor"), form = $("#editor-form");
  let editIndex = -1, photos = [], uploading = 0;
  function renderPhotos() {
    $("#photo-grid").innerHTML = photos.map((u, i) => `
      <span class="photo-tile">
        <img src="${esc(u)}" alt="Photo ${i + 1}" />
        ${i === 0 ? '<span class="photo-main">Main</span>' : `<button type="button" class="photo-btn star" data-main="${i}" aria-label="Make photo ${i + 1} the main photo">★</button>`}
        <button type="button" class="photo-btn" data-unphoto="${i}" aria-label="Remove photo ${i + 1}">×</button>
      </span>`).join("");
  }
  function openEditor(i) {
    editIndex = i;
    const p = i >= 0 ? products[i] : { name: "", category: "", price: "", oldPrice: "", description: "", isNew: true, soldOut: false, images: [] };
    $("#editor-title").textContent = i >= 0 ? "Edit product" : "Add a product";
    form.name.value = p.name; form.category.value = p.category; form.price.value = p.price;
    form.code.value = p.code || ""; codeAuto = !p.code;
    form.cost.value = p.cost != null ? p.cost : ""; showPrivateCode();
    form.oldPrice.value = p.oldPrice || ""; form.description.value = p.description || "";
    form.isNew.checked = !!p.isNew; form.soldOut.checked = !!p.soldOut;
    photos = [...(p.images || [])];
    renderPhotos();
    tryOn = p.tryOn || ""; cut = null;
    studio = null; $("#studio").hidden = true;
    renderTryOn();
    $("#cutout").hidden = true; $("#tryon-status").textContent = "";
    $("#editor-error").textContent = ""; $("#photo-status").textContent = "";
    editor.hidden = false;
    document.documentElement.style.overflow = "hidden";
    form.name.focus();
  }
  function closeEditor() { editor.hidden = true; document.documentElement.style.overflow = ""; }
  editor.addEventListener("click", (e) => {
    if (e.target.closest("[data-close-editor]")) return closeEditor();
    const m = e.target.closest("[data-main]");
    if (m) { const [x] = photos.splice(Number(m.dataset.main), 1); photos.unshift(x); return renderPhotos(); }
    const r = e.target.closest("[data-unphoto]");
    if (r) { photos.splice(Number(r.dataset.unphoto), 1); renderPhotos(); }
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !editor.hidden) closeEditor(); });

  // Open a photo the way the phone shows it: an <img> applies the photo's rotation (EXIF), while
  // Safari's createImageBitmap ignores it and turned iPhone photos sideways. width/height = upright size.
  function fileImage(file) {
    return new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => { img.width = img.naturalWidth; img.height = img.naturalHeight; ok(img); setTimeout(() => URL.revokeObjectURL(img.src), 60000); };
      img.onerror = () => { URL.revokeObjectURL(img.src); fail(new Error("bad photo")); };
      img.src = URL.createObjectURL(file);
    });
  }
  // Shrink phone photos before uploading (max 1600px, JPEG) so the shop stays fast
  async function shrink(file) {
    const bmp = await fileImage(file).catch(() => null);
    if (!bmp) throw new Error(`Couldn't read ${file.name} — try a JPG or PNG.`);
    const scale = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.85).split(",")[1];
  }
  $("#photo-input").addEventListener("change", async (e) => {
    const files = [...e.target.files];
    e.target.value = "";
    for (let k = 0; k < files.length; k++) {
      uploading++;
      $("#photo-status").textContent = `Uploading photo ${k + 1} of ${files.length}…`;
      try {
        const { url } = await A.api("/admin/photos", { method: "POST", body: { type: "image/jpeg", data: await shrink(files[k]) } });
        photos.push(url); renderPhotos();
      } catch (err) { $("#photo-status").textContent = err.message; uploading--; return; }
      uploading--;
    }
    $("#photo-status").textContent = `${files.length} photo${files.length === 1 ? "" : "s"} added ✓`;
  });

  // ---------- photo studio: new background colour + adjustments, jewelry untouched (studio.js) ----------
  const St = window.RuviStudio;
  const NO_ADJ = { brightness: 0, contrast: 0, warmth: 0, colour: 0, sharpness: 0 };
  let studio = null; // { photo, img, small, prep, tiles: Map(id → canvas), colour, hex, opts }
  const studioStatus = (t) => ($("#photo-status").textContent = t);
  function renderStudioPhotos() {
    $("#studio-photos").innerHTML = photos.map((u, i) =>
      `<button type="button" data-studio-photo="${i}" aria-pressed="${!!studio && studio.photo === i}" aria-label="Photo ${i + 1}"><img src="${esc(u)}" alt="" /></button>`).join("");
  }
  function studioTile(id, label, canvas) {
    const b = document.createElement("button");
    b.type = "button"; b.dataset.studioColour = id; b.setAttribute("aria-pressed", String(studio.colour === id));
    const thumb = document.createElement("canvas");
    const k = 160 / canvas.height;
    thumb.width = Math.round(canvas.width * k); thumb.height = 160;
    thumb.getContext("2d").drawImage(canvas, 0, 0, thumb.width, thumb.height);
    b.append(thumb);
    const l = document.createElement("span"); l.textContent = label; b.append(l);
    return b;
  }
  let previewFrame = 0;
  function studioPreview() {
    cancelAnimationFrame(previewFrame);
    previewFrame = requestAnimationFrame(() => {
      if (!studio || !studio.small) return;
      const base = studio.tiles.get(studio.colour) || studio.small;
      const out = St.adjust(base, studio.opts, studio.prep), pv = $("#studio-preview");
      pv.width = out.width; pv.height = out.height;
      pv.getContext("2d").drawImage(out, 0, 0);
    });
  }
  function studioSetSliders() { $$("#studio [data-adj]").forEach((r) => (r.value = studio.opts[r.dataset.adj])); }
  function studioSelect(id) {
    studio.colour = id;
    $$("#studio-grid [data-studio-colour]").forEach((x) => x.setAttribute("aria-pressed", String(x.dataset.studioColour === id)));
    studioPreview();
  }
  async function studioPick(i) {
    const keepOpts = studio ? studio.opts : { ...NO_ADJ };
    studio = { photo: i, colour: "original", tiles: new Map(), opts: keepOpts };
    renderStudioPhotos(); studioSetSliders();
    $("#studio-add").disabled = $("#studio-main").disabled = true;
    const grid = $("#studio-grid");
    grid.innerHTML = '<p class="studio-busy">Making the colours…</p>';
    let img;
    try { img = await loadEditable(photos[i]); } catch (err) { grid.innerHTML = `<p class="studio-busy">${esc(err.message)}</p>`; return; }
    if (!studio || studio.photo !== i) return;
    const k = Math.min(1, 560 / img.naturalHeight), c = document.createElement("canvas");
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    await new Promise((r) => setTimeout(r, 30)); // let "Making the colours…" show first
    const prep = St.prepare(c), good = St.suggest(c, prep);
    Object.assign(studio, { img, small: c, prep });
    studio.tiles.set("original", c);
    grid.innerHTML = "";
    grid.append(studioTile("original", "Original", c));
    const colours = [...St.COLORS].sort((a, b) => (good.includes(b.id) ? 1 : 0) - (good.includes(a.id) ? 1 : 0));
    for (const col of colours) {
      const t = St.restyle(c, col.hex, prep);
      studio.tiles.set(col.id, t);
      grid.append(studioTile(col.id, col.name + (good.includes(col.id) ? " ★" : ""), t));
    }
    $("#studio-add").disabled = $("#studio-main").disabled = false;
    studioPreview();
  }
  $("#studio-open").addEventListener("click", () => {
    if (!photos.length) return studioStatus("Add a photo first, then edit it.");
    $("#studio").hidden = false;
    studio = null;
    studioPick(0);
    $("#studio").scrollIntoView({ block: "nearest", behavior: "smooth" });
  });
  $("#studio-close").addEventListener("click", () => { studio = null; $("#studio").hidden = true; });
  $("#studio").addEventListener("click", (e) => {
    const ph = e.target.closest("[data-studio-photo]");
    if (ph) return studioPick(Number(ph.dataset.studioPhoto));
    const col = e.target.closest("[data-studio-colour]");
    if (col && studio && studio.small) studioSelect(col.dataset.studioColour);
  });
  $("#studio-colour").addEventListener("input", (e) => {
    if (!studio || !studio.prep) return;
    const hex = e.target.value, t = St.restyle(studio.small, hex, studio.prep);
    studio.tiles.set("custom", t); studio.hex = hex;
    const old = $('#studio-grid [data-studio-colour="custom"]'), tile = studioTile("custom", "Your colour", t);
    if (old) old.replaceWith(tile); else $("#studio-grid").append(tile);
    studioSelect("custom");
  });
  $("#studio").addEventListener("input", (e) => {
    const r = e.target.closest("[data-adj]");
    if (!r || !studio) return;
    studio.opts[r.dataset.adj] = Number(r.value);
    studioPreview();
  });
  $("#studio-auto").addEventListener("click", () => {
    if (!studio || !studio.small) return;
    studio.opts = St.auto(studio.small);
    studioSetSliders(); studioPreview();
  });
  $("#studio-reset").addEventListener("click", () => { if (studio) { studio.opts = { ...NO_ADJ }; studioSetSliders(); studioPreview(); } });
  async function studioSave(asMain) {
    if (!studio || !studio.img) return;
    const id = studio.colour, col = St.COLORS.find((c) => c.id === id);
    const hex = id === "custom" ? studio.hex : col && col.hex;
    const changed = Object.values(studio.opts).some((v) => v);
    if (id === "original" && !changed) return studioStatus("Pick a background or move a slider first — this photo is already in the product.");
    const label = id === "original" ? "edited" : id === "custom" ? "your-colour" : col.name.toLowerCase();
    $("#studio-add").disabled = $("#studio-main").disabled = true;
    uploading++; studioStatus(`Making the ${label} photo…`);
    try {
      const img = studio.img, k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      await new Promise((r) => setTimeout(r, 30));
      const prepFull = St.prepare(c);
      let out = hex ? St.restyle(c, hex, prepFull) : c;
      if (changed) out = St.adjust(out, studio.opts, prepFull);
      const { url } = await A.api("/admin/photos", { method: "POST", body: { type: "image/jpeg", data: out.toDataURL("image/jpeg", 0.88).split(",")[1] } });
      if (asMain) photos.unshift(url); else photos.splice(studio.photo + 1, 0, url);
      if (asMain) studio.photo++;
      renderPhotos(); renderStudioPhotos();
      studioStatus(`New photo added ✓ — your original is kept. Remember to save the product.`);
    } catch (err) { studioStatus(err.message); }
    uploading--;
    $("#studio-add").disabled = $("#studio-main").disabled = false;
  }
  $("#studio-add").addEventListener("click", () => studioSave(false));
  $("#studio-main").addEventListener("click", () => studioSave(true));

  // ---------- try-on picture: the piece on a see-through background ----------
  // Made here in the browser from a product photo: the background colours (read from the photo's
  // edges, plus any spot the owner taps) are made see-through, and stray specks are cleaned up.
  let tryOn = "", cut = null;
  function renderTryOn() {
    $("#tryon-thumb").innerHTML = tryOn ? `<img src="${esc(tryOn)}" alt="Try-on picture" />` : '<span class="muted">No try-on picture yet</span>';
    $("#tryon-remove").hidden = !tryOn;
    $("#tryon-test").hidden = !tryOn;
  }
  const tryStatus = (t) => ($("#tryon-status").textContent = t);
  function loadEditable(src) {
    return new Promise((ok, fail) => {
      const img = new Image();
      img.crossOrigin = "anonymous"; // so the picture can be edited (the photo server allows this)
      img.onload = () => ok(img);
      img.onerror = () => fail(new Error("Couldn't open that photo for editing."));
      img.src = /^https?:/.test(src) ? src + (src.includes("?") ? "&" : "?") + "cut" : src;
    });
  }
  // The most common colours around the photo's edges = the background
  function edgeColours(img) {
    const { width: w, height: h, data: d } = img, buckets = new Map();
    let total = 0;
    const add = (x, y) => {
      const i = (y * w + x) * 4, key = (d[i] >> 5) << 6 | (d[i + 1] >> 5) << 3 | (d[i + 2] >> 5);
      const b = buckets.get(key) || { n: 0, r: 0, g: 0, b: 0 };
      b.n++; b.r += d[i]; b.g += d[i + 1]; b.b += d[i + 2]; buckets.set(key, b); total++;
    };
    for (let x = 0; x < w; x += 3) { add(x, 0); add(x, h - 1); add(x, 1); add(x, h - 2); }
    for (let y = 0; y < h; y += 3) { add(0, y); add(w - 1, y); add(1, y); add(w - 2, y); }
    return [...buckets.values()].sort((a, b) => b.n - a.n).filter((b) => b.n / total > 0.06).slice(0, 4)
      .map((b) => [b.r / b.n, b.g / b.n, b.b / b.n]);
  }
  function startCutout(source) {
    const w0 = source.naturalWidth || source.width, h0 = source.naturalHeight || source.height;
    const k = Math.min(1, 1100 / Math.max(w0, h0));
    const c = $("#cutout-canvas");
    c.width = Math.round(w0 * k); c.height = Math.round(h0 * k);
    const ctx = c.getContext("2d", { willReadFrequently: true });
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.drawImage(source, 0, 0, c.width, c.height);
    let orig;
    try { orig = ctx.getImageData(0, 0, c.width, c.height); }
    catch { tryStatus("Couldn't edit this photo here — try “Upload a cut-out” with the photo from your phone."); return; }
    cut = { c, ctx, orig, keys: edgeColours(orig), taps: [], erased: new Uint8Array(c.width * c.height), history: [] };
    setEraser(false);
    $("#cutout").hidden = false;
    applyCut();
    tryStatus("");
    $("#cutout").scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
  let cutFrame = 0, cutDirty = false;
  function applyCut() { // redraw on the next frame (sliders fire many times a second)
    cutDirty = true;
    cancelAnimationFrame(cutFrame);
    cutFrame = requestAnimationFrame(renderCut);
  }
  function renderCut() {
    cancelAnimationFrame(cutFrame);
    if (!cut || !cutDirty) return;
    cutDirty = false;
    {
      const { orig, ctx } = cut, w = orig.width, h = orig.height, n = w * h;
      const keys = [...cut.keys, ...cut.taps.map((t) => t.rgb)], tol = Number($("#cutout-strength").value), soft = 16, lim = tol + soft;
      const dark = keys.map((k) => 0.3 * k[0] + 0.59 * k[1] + 0.11 * k[2] < 70); // dark velvet etc.
      const src = orig.data, out = new ImageData(new Uint8ClampedArray(src), w, h), d = out.data;
      const near = new Float32Array(n), nearDark = new Float32Array(n);
      for (let i = 0; i < n; i++) {
        const r = src[i * 4], g = src[i * 4 + 1], b = src[i * 4 + 2];
        let m = Infinity, md = Infinity;
        for (let j = 0; j < keys.length; j++) {
          const dr = r - keys[j][0], dg = g - keys[j][1], db = b - keys[j][2];
          const dd = Math.sqrt(2 * dr * dr + 4 * dg * dg + 3 * db * db) / 3;
          if (dd < m) m = dd;
          if (dark[j] && dd < md) md = dd;
        }
        near[i] = m; nearDark[i] = md;
      }
      // Background = colours like the background that connect to the photo's edge or to a spot the owner tapped
      // (so a light chain next to a light wall isn't removed), plus dark backdrop showing through gaps.
      const bg = new Uint8Array(n), queue = new Int32Array(n);
      let qh = 0, qt = 0;
      const seed = (i) => { if (!bg[i] && near[i] < tol) { bg[i] = 1; queue[qt++] = i; } };
      for (let x = 0; x < w; x++) { seed(x); seed(n - w + x); }
      for (let y = 0; y < h; y++) { seed(y * w); seed(y * w + w - 1); }
      cut.taps.forEach((t) => seed(t.y * w + t.x));
      while (qh < qt) {
        const q = queue[qh++], x = q % w;
        if (x > 0) seed(q - 1);
        if (x < w - 1) seed(q + 1);
        if (q >= w) seed(q - w);
        if (q < n - w) seed(q + w);
      }
      const ramp = (v) => (v <= tol ? 0 : v >= lim ? 1 : (v - tol) / soft);
      const alpha = new Uint8Array(n);
      const touchesBg = (i) => { const x = i % w; return (x > 0 && bg[i - 1]) || (x < w - 1 && bg[i + 1]) || (i >= w && bg[i - w]) || (i < n - w && bg[i + w]); };
      for (let i = 0; i < n; i++) {
        // the background itself is clear; its outline fades softly into the piece
        const edge = bg[i] ? 0 : near[i] < lim && touchesBg(i) ? ramp(near[i]) : 1;
        alpha[i] = cut.erased[i] ? 0 : Math.round(Math.min(edge, ramp(nearDark[i])) * src[i * 4 + 3]);
      }
      // drop dust and specks: keep only pieces that are a reasonable size next to the biggest one
      const label = new Int32Array(n), sizes = [0], stack = [];
      for (let i = 0; i < n; i++) {
        if (alpha[i] < 128 || label[i]) continue;
        const id = sizes.length; let size = 0;
        label[i] = id; stack.push(i);
        while (stack.length) {
          const q = stack.pop(); size++;
          const x = q % w;
          if (x > 0 && alpha[q - 1] >= 128 && !label[q - 1]) { label[q - 1] = id; stack.push(q - 1); }
          if (x < w - 1 && alpha[q + 1] >= 128 && !label[q + 1]) { label[q + 1] = id; stack.push(q + 1); }
          if (q >= w && alpha[q - w] >= 128 && !label[q - w]) { label[q - w] = id; stack.push(q - w); }
          if (q < n - w && alpha[q + w] >= 128 && !label[q + w]) { label[q + w] = id; stack.push(q + w); }
        }
        sizes.push(size);
      }
      const min = Math.max(30, Math.max(...sizes) * 0.004);
      const big = (q) => q >= 0 && q < n && label[q] && sizes[label[q]] >= min;
      for (let i = 0; i < n; i++) {
        const x = i % w;
        // soft edge pixels belong to the piece they touch
        const keep = label[i] ? sizes[label[i]] >= min : alpha[i] > 0 && (big(x > 0 ? i - 1 : -1) || big(x < w - 1 ? i + 1 : -1) || big(i - w) || big(i + w));
        d[i * 4 + 3] = keep ? alpha[i] : 0;
      }
      ctx.putImageData(out, 0, 0);
    }
  }
  // Crop to the piece, keep it under 1000px, and upload it as a see-through picture
  async function uploadCutout(canvas) {
    const { width: w, height: h } = canvas, d = canvas.getContext("2d").getImageData(0, 0, w, h).data;
    let x0 = w, y0 = h, x1 = -1, y1 = -1;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 12) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
    if (x1 < 0) throw new Error("Nothing is left — lower the strength or tap “Undo”.");
    const pad = Math.round(Math.max(x1 - x0, y1 - y0) * 0.02);
    x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(w - 1, x1 + pad); y1 = Math.min(h - 1, y1 + pad);
    const k = Math.min(1, 1000 / Math.max(x1 - x0 + 1, y1 - y0 + 1));
    const o = document.createElement("canvas");
    o.width = Math.round((x1 - x0 + 1) * k); o.height = Math.round((y1 - y0 + 1) * k);
    o.getContext("2d").drawImage(canvas, x0, y0, x1 - x0 + 1, y1 - y0 + 1, 0, 0, o.width, o.height);
    let url = o.toDataURL("image/webp", 0.92), type = "image/webp";
    if (!url.startsWith("data:image/webp")) { url = o.toDataURL("image/png"); type = "image/png"; }
    const { url: saved } = await A.api("/admin/photos", { method: "POST", body: { type, data: url.split(",")[1] } });
    return saved;
  }
  const seeThrough = (c) => { // does a picture already have a see-through background?
    const d = c.getContext("2d").getImageData(0, 0, c.width, c.height).data;
    let clear = 0, n = 0;
    for (let i = 3; i < d.length; i += 4 * 7) { n++; if (d[i] < 250) clear++; }
    return clear / n > 0.05;
  };

  $("#tryon-make").addEventListener("click", async () => {
    if (!photos[0]) return tryStatus("Add a photo first, then cut it out.");
    tryStatus("Opening the photo…");
    try { startCutout(await loadEditable(photos[0])); } catch (err) { tryStatus(err.message); }
  });
  $("#tryon-input").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    const bmp = await fileImage(file).catch(() => null);
    if (!bmp) return tryStatus(`Couldn't read ${file.name} — try a PNG or JPG.`);
    const k = Math.min(1, 1100 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d").drawImage(bmp, 0, 0, c.width, c.height);
    if (!seeThrough(c)) { startCutout(c); tryStatus("This picture still has a background — tap it to remove it, then “Use this”."); return; }
    uploading++; tryStatus("Uploading the try-on picture…");
    try { tryOn = await uploadCutout(c); renderTryOn(); tryStatus("Try-on picture added ✓ — remember to save the product."); }
    catch (err) { tryStatus(err.message); }
    uploading--;
  });
  $("#tryon-test").addEventListener("click", (e) => {
    const p = { name: form.name.value.trim() || "This piece", category: form.category.value.trim(), tryOn };
    if (!canTryOn(p)) return tryStatus("Try-on works for earrings, necklaces, rings and bracelets — set the category first.");
    openTryOn(p, e.currentTarget);
  });
  $("#tryon-remove").addEventListener("click", () => { tryOn = ""; renderTryOn(); tryStatus("Try-on picture removed — save the product to update the shop."); });
  $("#cutout-strength").addEventListener("input", applyCut);
  // Eraser: rub out anything the tap can't catch (shown instantly, worked into the cut-out on release)
  let erasing = false, stroke = null;
  function setEraser(on) {
    erasing = on;
    $("#cutout-eraser").setAttribute("aria-pressed", String(on));
    $("#cutout-wand").setAttribute("aria-pressed", String(!on));
    $("#cutout").classList.toggle("erasing", on);
    $("#cutout-help").textContent = on
      ? "Rub over anything that isn't the jewelry to erase it."
      : "Tap any background that's still showing to remove it. Only the jewelry should be left on the checks.";
  }
  $("#cutout-wand").addEventListener("click", () => setEraser(false));
  $("#cutout-eraser").addEventListener("click", () => setEraser(true));
  const canvasPoint = (e) => {
    const r = cut.c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * cut.c.width, y: ((e.clientY - r.top) / r.height) * cut.c.height };
  };
  function eraseAt(pt) {
    const { c, ctx, erased } = cut, rad = Math.max(6, Math.round(Math.max(c.width, c.height) * 0.018));
    const from = stroke.last || pt, steps = Math.max(1, Math.ceil(Math.hypot(pt.x - from.x, pt.y - from.y) / (rad / 2)));
    ctx.save(); ctx.globalCompositeOperation = "destination-out";
    for (let k = 1; k <= steps; k++) {
      const cx = from.x + ((pt.x - from.x) * k) / steps, cy = from.y + ((pt.y - from.y) * k) / steps;
      ctx.beginPath(); ctx.arc(cx, cy, rad, 0, Math.PI * 2); ctx.fill();
      for (let y = Math.max(0, Math.floor(cy - rad)); y <= Math.min(c.height - 1, Math.ceil(cy + rad)); y++)
        for (let x = Math.max(0, Math.floor(cx - rad)); x <= Math.min(c.width - 1, Math.ceil(cx + rad)); x++)
          if ((x - cx) ** 2 + (y - cy) ** 2 <= rad * rad) erased[y * c.width + x] = 1;
    }
    ctx.restore();
    stroke.last = pt;
  }
  $("#cutout-canvas").addEventListener("pointerdown", (e) => {
    if (!cut || !erasing) return;
    e.preventDefault();
    try { e.currentTarget.setPointerCapture(e.pointerId); } catch {}
    stroke = { last: null };
    renderCut();
    cut.history.push({ erased: cut.erased.slice() });
    eraseAt(canvasPoint(e));
  });
  $("#cutout-canvas").addEventListener("pointermove", (e) => { if (cut && stroke) eraseAt(canvasPoint(e)); });
  const endStroke = () => { if (stroke) { stroke = null; applyCut(); } };
  $("#cutout-canvas").addEventListener("pointerup", endStroke);
  $("#cutout-canvas").addEventListener("pointercancel", endStroke);
  $("#cutout-canvas").addEventListener("click", (e) => {
    if (!cut || erasing) return;
    const r = cut.c.getBoundingClientRect();
    const x = Math.floor(((e.clientX - r.left) / r.width) * cut.c.width), y = Math.floor(((e.clientY - r.top) / r.height) * cut.c.height);
    const { data: d, width: w, height: h } = cut.orig;
    let sr = 0, sg = 0, sb = 0, n = 0;
    for (let yy = Math.max(0, y - 2); yy <= Math.min(h - 1, y + 2); yy++) for (let xx = Math.max(0, x - 2); xx <= Math.min(w - 1, x + 2); xx++) {
      const i = (yy * w + xx) * 4; sr += d[i]; sg += d[i + 1]; sb += d[i + 2]; n++;
    }
    if (!n) return;
    cut.taps.push({ x: Math.min(w - 1, Math.max(0, x)), y: Math.min(h - 1, Math.max(0, y)), rgb: [sr / n, sg / n, sb / n] });
    cut.history.push({ tap: true });
    applyCut();
  });
  $("#cutout-undo").addEventListener("click", () => {
    if (!cut || !cut.history.length) return;
    const last = cut.history.pop();
    if (last.tap) cut.taps.pop(); else cut.erased = last.erased;
    applyCut();
  });
  $("#cutout-cancel").addEventListener("click", () => { cut = null; $("#cutout").hidden = true; tryStatus(""); });
  $("#cutout-use").addEventListener("click", async () => {
    if (!cut) return;
    const btn = $("#cutout-use");
    btn.disabled = true; uploading++; tryStatus("Uploading the try-on picture…");
    renderCut(); // make sure the latest changes are in
    try {
      tryOn = await uploadCutout(cut.c);
      cut = null; $("#cutout").hidden = true; renderTryOn();
      tryStatus("Try-on picture added ✓ — remember to save the product.");
    } catch (err) { tryStatus(err.message); }
    uploading--; btn.disabled = false;
  });

  form.addEventListener("submit", (e) => {
    e.preventDefault();
    const err = $("#editor-error");
    if (uploading) { err.textContent = "Please wait for the photos to finish uploading."; return; }
    if (cut) { err.textContent = "Finish the try-on picture first — tap “Use this” or “Cancel”."; return; }
    const name = form.name.value.trim(), price = Number(form.price.value);
    if (!name) { err.textContent = "Please give the product a name."; return form.name.focus(); }
    if (!(price >= 0) || form.price.value === "") { err.textContent = "Please enter a price."; return form.price.focus(); }
    const p = {
      id: editIndex >= 0 ? products[editIndex].id : "p" + Date.now().toString(36),
      name, category: form.category.value.trim() || "Jewelry", price: Math.round(price),
      code: form.code.value.trim().toUpperCase().replace(/[^A-Z0-9-]/g, "") || undefined,
      cost: form.cost.value !== "" ? Math.round(Number(form.cost.value)) : undefined,
      oldPrice: form.oldPrice.value ? Math.round(Number(form.oldPrice.value)) : undefined,
      description: form.description.value.trim(), isNew: form.isNew.checked, soldOut: form.soldOut.checked, images: photos,
      tryOn: tryOn || undefined,
    };
    if (editIndex >= 0) products[editIndex] = p; else products.unshift(p);
    closeEditor(); renderProducts(); save(true);
    toast(editIndex >= 0 ? "Product updated" : "Product added");
  });

  // ---------- orders ----------
  const STATUSES = ["new", "confirmed", "shipped", "delivered", "cancelled"];
  let orders = [], filter = "open";
  const when = (iso) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
  async function loadOrders() {
    const el = $("#tab-orders");
    el.innerHTML = `<p class="muted">Loading orders…</p>`;
    try { orders = (await A.api("/admin/orders")).orders || []; }
    catch (e) { el.innerHTML = `<p class="acct-status">Couldn't load orders: ${esc(e.message)}</p>`; return; }
    renderOrders();
  }
  function renderOrders() {
    const list = orders.filter((o) => filter === "all" || (filter === "open" ? !["delivered", "cancelled"].includes(o.status) : o.status === filter));
    $("#tab-orders").innerHTML = `
      <div class="admin-bar">
        <label class="sort"><span>Show</span>
          <select id="order-filter">
            ${[["open", "Open orders"], ["all", "All orders"], ...STATUSES.map((s) => [s, s[0].toUpperCase() + s.slice(1)])]
              .map(([v, l]) => `<option value="${v}" ${v === filter ? "selected" : ""}>${l}</option>`).join("")}
          </select></label>
        <button type="button" class="link-btn small" id="refresh-orders">Refresh</button>
      </div>
      <p class="muted small" style="margin-bottom:14px">Orders appear here when signed-in customers send them. Orders from guests arrive only in WhatsApp.</p>
      ${list.length ? list.map((o) => {
        const phone = String(o.phone || "").replace(/\D/g, "");
        return `
        <article class="order-card admin-order">
          <div class="order-top"><span class="order-no">${esc(o.number)}</span><span class="muted small">${esc(when(o.createdAt))}</span></div>
          <p><strong>${esc(o.name || "No name")}</strong> · ${esc(o.email)}${phone ? ` · <a href="https://wa.me/${phone}" target="_blank" rel="noopener">${esc(o.phone)}</a>` : ""}</p>
          ${o.address ? `<p class="muted small">${esc(o.address)}</p>` : ""}
          <ul class="order-items">${o.items.map((i) => `<li>${esc(i.name)}${i.code ? ` (${esc(i.code)})` : ""} × ${i.qty} — ${money(i.price * i.qty)}</li>`).join("")}</ul>
          <p>Total <strong>${money(o.total)}</strong>${o.giftWrap ? " · gift wrapped" : ""}${o.shipping ? ` · shipping ${money(o.shipping)}` : " · free shipping"}</p>
          ${o.giftNote ? `<p class="muted small">Gift note: “${esc(o.giftNote)}”</p>` : ""}
          ${o.unverifiedPrices ? `<p class="acct-status">Some prices couldn't be checked against your product list — double-check this order.</p>` : ""}
          <label class="sort"><span>Status</span>
            <select data-order="${esc(o.pk)}|${esc(o.sk)}">${STATUSES.map((s) => `<option ${s === o.status ? "selected" : ""}>${s}</option>`).join("")}</select>
          </label>
        </article>`;
      }).join("") : `<p class="muted">No ${filter === "all" ? "" : filter === "open" ? "open " : filter + " "}orders.</p>`}`;
  }
  $("#tab-orders").addEventListener("change", async (e) => {
    if (e.target.id === "order-filter") { filter = e.target.value; return renderOrders(); }
    const sel = e.target.closest("[data-order]");
    if (!sel) return;
    const [pk, sk] = sel.dataset.order.split("|");
    try {
      await A.api("/admin/orders", { method: "PATCH", body: { pk, sk, status: sel.value } });
      const o = orders.find((x) => x.pk === pk && x.sk === sk);
      if (o) o.status = sel.value;
      toast(`Marked as ${sel.value}`);
    } catch (err) { toast(err.message); }
  });
  $("#tab-orders").addEventListener("click", (e) => { if (e.target.closest("#refresh-orders")) loadOrders(); });

  await loadProducts();
  if (!loaded) return;
})();
