/* Tended: a personal morning Bible reading app. All data stays on this device; journal entries and
   Thoughts for Later are also sent to Apple Notes through two small Apple Shortcuts. */
(() => {
  const P = window.PLAN;
  const KEY = "tended.v1";
  const VERSION_NAME = "World English Bible";
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /* ---------- state ---------- */
  const fresh = () => ({ done: {}, read: {}, journal: {}, thoughts: [], scale: 1,
    shortcuts: { journal: "Tended Journal", thoughts: "Tended Thoughts" } });
  let S = fresh();
  try { const raw = localStorage.getItem(KEY); if (raw) S = Object.assign(fresh(), JSON.parse(raw)); } catch (e) {}
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
  document.documentElement.style.setProperty("--scale", S.scale);

  /* ---------- dates (always local) ---------- */
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const parse = s => { const [y, m, d] = s.split("-").map(Number); return new Date(y, m - 1, d); };
  const today = () => iso(new Date());
  const fmt = (s, o) => parse(s).toLocaleDateString(undefined, o);
  const long = s => fmt(s, { weekday: "long", month: "long", day: "numeric" });
  const short = s => fmt(s, { weekday: "short", month: "short", day: "numeric" });
  const daysBetween = (a, b) => Math.round((parse(b) - parse(a)) / 864e5);

  /* ---------- plan helpers ---------- */
  const seasonIdx = id => P.seasons.findIndex(s => s.id === id);
  const seasonOf = id => P.seasons[seasonIdx(id)];
  const currentSeasonIdx = () => { const t = today(); let i = 0; P.seasons.forEach((s, k) => { if (s.start <= t) i = k; }); return i; };
  const trackFor = dateStr => { const d = parse(dateStr).getDay(); return d === 6 ? "sab" : d === 0 ? "sun" : "w"; };
  const byId = id => P.entries.find(e => e.id === id);

  function pickToday() {
    const t = today(), track = trackFor(t);
    const doneToday = P.entries.find(e => e.track === track && S.done[e.id] === t);
    if (doneToday) return doneToday;
    const si = currentSeasonIdx();
    const open = P.entries.filter(e => e.track === track && !S.done[e.id]);
    return open.find(e => seasonIdx(e.season) >= si) || open[0] || null;
  }
  function seasonLabel(e, preview) {
    const s = seasonOf(e.season); const t = today();
    const ref = preview || !(t >= s.start) ? e.date : t;
    const n = Math.max(1, daysBetween(s.start, ref < s.start ? s.start : ref) + 1);
    const label = { w: "", sun: "Sunday", sab: "Sabbath" }[e.track];
    return `${s.name} · Week ${Math.ceil(n / 7)} · Day ${n}${label ? " · " + label : ""}`;
  }

  /* ---------- Bible text ---------- */
  let BOOKS = [];
  const bookCache = {};
  const bookMeta = code => BOOKS.find(b => b.code === code);
  const bookName = (code, fallback) => { const n = bookMeta(code)?.name || fallback || code; return n === "Psalms" ? "Psalm" : n; };
  const loadBook = code => bookCache[code] || (bookCache[code] = fetch(`data/bible/${code}.json`).then(r => { if (!r.ok) throw new Error(code); return r.json(); }));

  function parseRefs(refs) {
    const out = [];
    refs.split(";").forEach(part => {
      const m = part.trim().match(/^(\w{3}) (\d+)(?::(\d+)-(?:(\d+):)?(\d+))?$/);
      if (!m) return;
      const [, code, c, v1, c2, v2] = m, ch = +c;
      if (!v1) out.push({ code, ch, a: 1, b: 999, label: `${ch}` });
      else if (!c2) out.push({ code, ch, a: +v1, b: +v2, label: `${ch}:${v1}–${v2}` });
      else {
        const lab = `${ch}:${v1}–${c2}:${v2}`;
        out.push({ code, ch, a: +v1, b: 999, label: lab, first: true });
        for (let k = ch + 1; k <= +c2; k++) out.push({ code, ch: k, a: 1, b: k === +c2 ? +v2 : 999, label: lab, cont: true });
      }
    });
    return out;
  }
  const refLabel = refs => {
    const seen = new Set();
    return parseRefs(refs).filter(p => !p.cont).map(p => {
      const name = bookName(p.code);
      const k = name + p.label; if (seen.has(k)) return null; seen.add(k);
      return `${name} ${p.label}`;
    }).filter(Boolean).join(" and ");
  };
  const wordsFor = refs => parseRefs(refs).reduce((n, p) => {
    const w = bookMeta(p.code)?.words?.[p.ch - 1] || 0, v = bookMeta(p.code)?.verses?.[p.ch - 1] || 1;
    const span = Math.min(p.b, v) - p.a + 1; return n + w * Math.max(0, span) / v;
  }, 0);
  const minutesFor = e => Math.max(3, Math.round(wordsFor(e.refs) / 160 + ({ w: 4, sun: 2, sab: 2 }[e.track] || 3)));

  function renderChapter(book, p) {
    const ch = book.c[p.ch - 1] || [];
    let html = "", cur = null, head = null;
    for (const para of ch) {
      if (para.t === "s") { head = para.s[0][1]; continue; }
      if (para.t === "d") { if (p.a === 1) html += `<p class="d">${esc(para.s[0][1])}</p>`; head = null; continue; }
      const segs = [];
      for (const [v, t] of para.s) { if (v != null) cur = v; if (cur != null && cur >= p.a && cur <= p.b) segs.push([v, t]); }
      if (segs.length) {
        if (head) html += `<h4>${esc(head)}</h4>`;
        html += `<p class="${para.t}">${segs.map(([v, t]) => (v != null ? `<sup>${v}</sup>` : "") + esc(t)).join(" ")}</p>`;
      }
      head = null;
    }
    return html;
  }
  async function renderPassages(refs) {
    const parts = parseRefs(refs);
    const books = await Promise.all(parts.map(p => loadBook(p.code)));
    let html = "";
    parts.forEach((p, i) => {
      const name = bookName(p.code, books[i].name);
      if (!p.cont) html += `${html ? "</div></div>" : ""}<div class="passage"><p class="ref">${esc(name)} ${esc(p.label)}</p><p class="ver">${VERSION_NAME}</p><div class="scripture">`;
      else html += `<h4>${esc(name)} ${p.ch}</h4>`;
      html += renderChapter(books[i], p);
    });
    return html + "</div></div>";
  }

  /* ---------- reading progress ---------- */
  function markVerses(refs) {
    parseRefs(refs).forEach(p => {
      const total = bookMeta(p.code)?.verses?.[p.ch - 1] || 0, k = `${p.code}.${p.ch}`;
      const set = new Set(S.read[k] === "all" ? [] : (S.read[k] || []));
      for (let v = p.a; v <= Math.min(p.b, total); v++) set.add(v);
      S.read[k] = set.size >= total ? "all" : [...set].sort((a, b) => a - b);
    });
  }
  const chapterState = (code, ch) => { const r = S.read[`${code}.${ch}`]; return r === "all" ? "full" : r && r.length ? "part" : ""; };
  const chaptersDone = () => Object.values(S.read).filter(v => v === "all").length;
  const totalChapters = () => BOOKS.reduce((n, b) => n + b.chapters, 0) || 1189;

  /* ---------- Apple Notes via Shortcuts ---------- */
  const runShortcut = (name, text) => { location.href = `shortcuts://run-shortcut?name=${encodeURIComponent(name)}&input=text&text=${encodeURIComponent(text)}`; };
  const sheet = $("#sheet");
  let sheetMode = null, sheetEntry = null;
  function openSheet(mode, e) {
    sheetMode = mode; sheetEntry = e;
    const t = today(), title = e ? `${e.title} (${refLabel(e.refs)})` : "";
    $("#sToast").textContent = "";
    if (mode === "journal") {
      $("#sTitle").textContent = "Journal";
      $("#sHelp").textContent = `Write your answers under each question. "Send to Notes" adds this to your journal note in Apple Notes.`;
      const qs = questionsFor(e);
      $("#sText").value = S.journal[t]?.[e.id] || `${long(t)}\n${title}\n\n` + qs.map((q, i) => `${qs.length > 1 ? i + 1 + ". " : ""}${q}\n\n`).join("\n");
    } else {
      $("#sTitle").textContent = "Thought for Later";
      $("#sHelp").textContent = `Write it down and let it go. It's added to your "Thoughts for Later" note and won't show up in your mornings.`;
      $("#sText").value = "";
    }
    sheet.showModal ? sheet.showModal() : sheet.setAttribute("open", "");
    setTimeout(() => {
      const ta = $("#sText"); ta.focus();
      if (mode === "journal") { const q = ta.value.indexOf("?\n"); const at = q >= 0 ? q + 2 : ta.value.length; ta.setSelectionRange(at, at); ta.scrollTop = 0; }
    }, 60);
  }
  const keepSheet = () => {
    const txt = $("#sText").value.trim(); if (!txt) return null; const t = today();
    if (sheetMode === "journal") { (S.journal[t] ||= {})[sheetEntry.id] = txt; }
    else { const head = `${long(t)}${sheetEntry ? " · " + refLabel(sheetEntry.refs) : ""}`; S.thoughts.push({ date: t, text: txt }); save(); return `${head}\n${txt}`; }
    save(); return txt;
  };
  $("#sCancel").onclick = () => { if (sheetMode === "journal") keepSheet(); sheet.close(); };
  $("#sCopy").onclick = async () => { const txt = $("#sText").value; try { await navigator.clipboard.writeText(txt); $("#sToast").textContent = "Copied."; } catch (e) { $("#sToast").textContent = "Couldn't copy here. Select the text and copy it instead."; } };
  $("#sSend").onclick = () => {
    const txt = keepSheet(); if (!txt) { $("#sToast").textContent = "Write something first."; return; }
    runShortcut(sheetMode === "journal" ? S.shortcuts.journal : S.shortcuts.thoughts, txt);
    $("#sToast").textContent = "Sent to Shortcuts. If nothing happened, see Settings to set up the shortcut.";
    setTimeout(() => sheet.open && sheet.close(), 1600);
  };

  /* ---------- quiet minute ---------- */
  let qTimer = null;
  function startQuiet() {
    const q = $("#quiet"); q.hidden = false; let left = 60; const t0 = Date.now();
    const tick = () => {
      left = Math.max(0, 60 - Math.floor((Date.now() - t0) / 1000));
      $("#qTime").textContent = `0:${String(left).padStart(2, "0")}`.replace("0:60", "1:00");
      $("#qWord").textContent = ((Date.now() - t0) % 8000) < 4000 ? "Breathe in" : "Breathe out";
      if (left === 0) { $("#qWord").textContent = "Be still, and know"; clearInterval(qTimer); }
    };
    tick(); qTimer = setInterval(tick, 250);
  }
  $("#qDone").onclick = () => { clearInterval(qTimer); $("#quiet").hidden = true; $("#read")?.scrollIntoView({ behavior: "smooth" }); };

  /* ---------- views ---------- */
  const view = $("#view");
  const questionsFor = e => e.questions?.length ? e.questions : [
    "What do I notice about God in this passage?",
    "What do I notice about myself as I read it?",
    "What is God inviting me to today?"
  ];
  function weekHTML() {
    const t = parse(today()), start = new Date(t); start.setDate(t.getDate() - t.getDay());
    const doneDates = new Set(Object.values(S.done));
    let n = 0;
    const cells = ["S", "M", "T", "W", "T", "F", "S"].map((d, i) => {
      const day = new Date(start); day.setDate(start.getDate() + i); const k = iso(day);
      const full = doneDates.has(k); if (full) n++;
      return `<span>${d}<i class="dot ${full ? "full" : ""} ${k === today() ? "today" : ""} ${i === 6 ? "rest" : ""}"></i></span>`;
    }).join("");
    const msg = n === 0 ? "Any morning is a good morning to begin. Saturday is your Sabbath." : `${n} ${n === 1 ? "morning" : "mornings"} with God this week.`;
    return `<div class="week">${cells}</div><p class="wk-note">${msg}</p>`;
  }
  function sideHTML(e) {
    const steps = e.track === "sab" ? [["read", "Read"], ["pray", "Rest"]]
      : e.track === "sun" ? [["read", "Read"], ["soul", "Before you serve"], ["pray", "Pray"]]
      : [["still", "Be still"], ["read", "Read"], ["context", "Behind the text"], ["soul", "For your soul"], ["questions", "Three questions"], ["pray", "Pray"]];
    const pct = (chaptersDone() / totalChapters() * 100).toFixed(1);
    return `<aside class="side"><div class="sticky">
      <div class="steps-box"><p class="slabel">This morning</p><ul class="steps">${steps.map(([id, l]) => `<li><a href="#" data-go="${id}"><i></i>${l}</a></li>`).join("")}</ul></div>
      <div><p class="slabel">This week</p>${weekHTML()}</div>
      <div><p class="slabel">Through the whole Bible</p><div class="big">${chaptersDone()} <small>of ${totalChapters().toLocaleString()} chapters</small></div><div class="bar"><b style="width:${pct}%"></b></div><p class="tiny">${P.entries.filter(x => S.done[x.id]).length} of ${P.entries.length} days in this plan</p></div>
      <div class="later"><p>A thought for teaching or your team? Save it as a <b>Thought for Later</b> and set it aside, so this morning stays yours.</p><button id="laterBtn">Thought for Later</button></div>
    </div></aside>`;
  }
  async function renderEntry(e, preview) {
    const t = today(), isDone = !!S.done[e.id];
    const passages = await renderPassages(e.refs);
    const qs = questionsFor(e);
    const banner = preview ? `<div class="banner"><span>${e.date ? "Planned for " + long(e.date) : ""}${isDone ? " · Read " + short(S.done[e.id]) : ""}</span><a href="#today">Back to today</a></div>` : "";
    let body = "";
    if (e.track === "sab") {
      body = `<section id="read">${passages}</section>
        <div class="pray" id="pray"><h2>Rest</h2>${e.note ? `<p>${esc(e.note)}</p>` : ""}<p>${esc(e.prompt || "Read the psalm once more, slowly. Then sit quietly with God for a few minutes. Nothing to fix, nothing to finish.")}</p></div>`;
    } else {
      const still = e.track === "w" ? `<div class="still" id="still"><span class="breath" aria-hidden="true"></span><p><strong>Be still for a moment.</strong> Breathe in slowly as the circle grows, out as it fades. You're not on duty here.</p><button class="small" id="quietBtn">A quiet minute</button></div>` : "";
      const ctx = e.context ? `<section class="block" id="context"><h2>Behind the text</h2>${e.context.map(p => `<p>${esc(p)}</p>`).join("")}</section>` : "";
      const soul = e.soul ? `<section class="block" id="soul"><h2>${e.track === "sun" ? "Before you serve" : "For your soul"}</h2>${e.soul.map(p => `<p>${esc(p)}</p>`).join("")}${e.voice ? `<p class="voice">${esc(e.voice)}</p>` : ""}</section>`
        : `<section class="block" id="soul"><h2>For your soul</h2><p class="pending">The reflection for this day is still being written. For now, read slowly and sit with the questions below.</p></section>`;
      const qTitle = qs.length === 1 ? "One question" : "Three questions";
      body = `${still}<section id="read">${passages}</section>${ctx}${soul}
        <section class="block" id="questions"><h2>${qTitle}</h2><ol class="q ${qs.length === 1 ? "one" : ""}">${qs.map(q => `<li>${esc(q)}</li>`).join("")}</ol></section>
        <div class="pray" id="pray"><h2>Pray</h2><p>${esc(e.prayer || "Choose one verse that stood out. Turn it into a short prayer in your own words.")}</p></div>`;
    }
    view.innerHTML = `<article class="sheet"><div class="main">${banner}
        <p class="season">${esc(seasonLabel(e, preview))}</p>
        <h1>${esc(e.title)}</h1>
        <div class="meta"><span><b>${esc(refLabel(e.refs))}</b></span><span>About ${minutesFor(e)} minutes</span></div>
        ${body}
        <div class="actions">
          <button class="primary ${isDone ? "done" : ""}" id="doneBtn">${isDone ? "Read ✓" : "Mark today as read"}</button>
          ${e.track !== "sab" ? `<button id="journalBtn">Journal in Apple Notes</button>` : ""}
        </div>
        <p class="after" id="after">${isDone && S.done[e.id] === t && !preview ? "Read today. See you tomorrow." : ""}</p>
      </div>${sideHTML(e)}</article>`;
    $("#doneBtn").onclick = () => {
      if (S.done[e.id]) { delete S.done[e.id]; }
      else { S.done[e.id] = t; markVerses(e.refs); }
      save(); renderEntry(e, preview).then(() => { if (S.done[e.id]) $("#after").textContent = preview ? "Marked as read." : "Read today. See you tomorrow."; $("#doneBtn").scrollIntoView({ block: "center" }); });
    };
    $("#journalBtn") && ($("#journalBtn").onclick = () => openSheet("journal", e));
    $("#laterBtn").onclick = () => openSheet("later", e);
    $("#quietBtn") && ($("#quietBtn").onclick = startQuiet);
    view.querySelectorAll("[data-go]").forEach(a => a.onclick = ev => { ev.preventDefault(); document.getElementById(a.dataset.go)?.scrollIntoView({ behavior: "smooth" }); });
    watchSteps();
  }
  let stepObs = null;
  function watchSteps() {
    stepObs?.disconnect();
    const links = [...view.querySelectorAll("[data-go]")]; if (!links.length) return;
    const targets = links.map(a => document.getElementById(a.dataset.go)).filter(Boolean);
    const setOn = id => links.forEach(a => a.classList.toggle("on", a.dataset.go === id));
    setOn(targets[0]?.id);
    stepObs = new IntersectionObserver(es => { es.forEach(x => { if (x.isIntersecting) setOn(x.target.id); }); }, { rootMargin: "-30% 0px -60% 0px" });
    targets.forEach(t => stepObs.observe(t));
  }

  function renderToday() {
    const e = pickToday();
    if (!e) { view.innerHTML = `<div class="panel"><h2>You've finished this plan</h2><p>Every day from Advent through Easter is read. A new season of readings is coming.</p></div>`; return; }
    return renderEntry(e, false);
  }

  function renderJourney() {
    const t = today(), next = pickToday();
    const blocks = P.seasons.map(s => {
      const es = P.entries.filter(e => e.season === s.id); if (!es.length) return "";
      const done = es.filter(e => S.done[e.id]).length;
      const last = es[es.length - 1].date;
      return `<section class="season-block"><h2>${esc(s.name)}</h2><p class="tiny">${short(es[0].date)} to ${short(last)} · ${done} of ${es.length} read</p>
        <ul class="rows">${es.map(e => {
          const st = S.done[e.id] ? `<span class="st ok">Read ✓</span>` : e.date < t ? `<span class="st">Catch up</span>` : "";
          const tag = e.track === "sab" ? `<span class="tag">Sabbath</span>` : e.track === "sun" ? `<span class="tag">Sunday</span>` : "";
          return `<li><a href="#day-${e.id}" class="${next && next.id === e.id ? "next" : ""}"><span class="when">${short(e.date)}</span><span><span class="t">${esc(e.title)}</span>${tag}<span class="r">${esc(refLabel(e.refs))}</span></span>${st}</a></li>`;
        }).join("")}</ul></section>`;
    }).join("");
    view.innerHTML = `<div class="pagehead"><h1>The journey</h1><p>Advent to Easter, following the story of Jesus through the church year. Missed days aren't piled up for you. Today's reading is highlighted, and you can open any day to read it.</p></div>${blocks}`;
  }

  function renderBible(code) {
    if (code && bookMeta(code)) {
      const b = bookMeta(code);
      const full = Array.from({ length: b.chapters }, (_, i) => chapterState(code, i + 1)).filter(x => x === "full").length;
      view.innerHTML = `<a class="back" href="#bible">‹ All books</a><div class="pagehead"><h1>${esc(b.name)}</h1><p>${full} of ${b.chapters} chapters read. Tap a chapter to read it.</p></div>
        <div class="chgrid">${Array.from({ length: b.chapters }, (_, i) => `<a href="#read-${code}-${i + 1}" class="${chapterState(code, i + 1)}">${i + 1}</a>`).join("")}</div>`;
      return;
    }
    const list = bs => bs.map(b => {
      const full = Array.from({ length: b.chapters }, (_, i) => chapterState(b.code, i + 1)).filter(x => x === "full").length;
      return `<li><a href="#bible-${b.code}"><span>${esc(b.name)}</span><span class="bar"><b style="width:${full / b.chapters * 100}%;${full ? "" : "min-width:0"}"></b></span><span class="n">${full} / ${b.chapters}</span></a></li>`;
    }).join("");
    const ot = BOOKS.slice(0, 39), nt = BOOKS.slice(39);
    const sum = bs => bs.reduce((n, b) => n + Array.from({ length: b.chapters }, (_, i) => chapterState(b.code, i + 1)).filter(x => x === "full").length, 0);
    view.innerHTML = `<div class="pagehead"><h1>The whole Bible</h1><p>${chaptersDone()} of ${totalChapters().toLocaleString()} chapters read. Chapters fill in as you finish them, in the plan or on your own.</p></div>
      <div class="bgrid"><section class="testament"><h2>Old Testament</h2><p class="tiny">${sum(ot)} of 929 chapters</p><ul class="books">${list(ot)}</ul></section>
      <section class="testament"><h2>New Testament</h2><p class="tiny">${sum(nt)} of 260 chapters</p><ul class="books">${list(nt)}</ul></section></div>`;
  }

  async function renderChapterReader(code, ch) {
    const b = bookMeta(code); if (!b) return renderBible();
    const html = await renderPassages(`${code} ${ch}`);
    const st = chapterState(code, ch);
    view.innerHTML = `<a class="back" href="#bible-${code}">‹ ${esc(b.name)}</a><article class="sheet" style="grid-template-columns:minmax(0,1fr)"><div class="main" style="border:0">${html}
      <div class="actions"><button class="primary ${st === "full" ? "done" : ""}" id="chBtn">${st === "full" ? "Read ✓" : "Mark chapter as read"}</button>
      ${ch < b.chapters ? `<a class="btn" href="#read-${code}-${ch + 1}">Next chapter</a>` : ""}</div></div></article>`;
    $("#chBtn").onclick = () => {
      const k = `${code}.${ch}`;
      if (S.read[k] === "all") delete S.read[k]; else S.read[k] = "all";
      save(); renderChapterReader(code, ch);
    };
    window.scrollTo(0, 0);
  }

  function renderSettings() {
    const sizes = [[0.9, "Smaller"], [1, "Standard"], [1.12, "Larger"], [1.25, "Largest"]];
    view.innerHTML = `<div class="pagehead"><h1>Settings</h1></div>
      <section class="panel"><h2>Text size</h2><p>For Scripture and reflections.</p><div class="sizes">${sizes.map(([v, l]) => `<button class="small ${S.scale === v ? "on" : ""}" data-size="${v}">${l}</button>`).join("")}</div></section>
      <section class="panel"><h2>Connect Apple Notes</h2>
        <p>Tended sends your journal and your Thoughts for Later to Apple Notes using two small shortcuts. Setting them up takes about five minutes, once.</p>
        <p><strong>1. Create two notes</strong></p>
        <ol><li>In Notes, create a note titled <strong>Journal</strong>.</li><li>Create another titled <strong>Thoughts for Later</strong>.</li></ol>
        <p><strong>2. Make the journal shortcut</strong></p>
        <ol><li>Open the <strong>Shortcuts</strong> app and tap <strong>+</strong>.</li>
          <li>Name it <strong>${esc(S.shortcuts.journal)}</strong> (tap the name at the top).</li>
          <li>Tap <strong>Add Action</strong>, search for <strong>Append to Note</strong> and choose it.</li>
          <li>Tap <strong>Note</strong> and pick your <strong>Journal</strong> note.</li>
          <li>Tap the text field, then choose <strong>Shortcut Input</strong>.</li>
          <li>Tap the <strong>ⓘ</strong> button and make sure it can receive <strong>Text</strong>. Tap <strong>Done</strong>.</li></ol>
        <p><strong>3. Make the thoughts shortcut</strong></p>
        <ol><li>Do the same again, naming it <strong>${esc(S.shortcuts.thoughts)}</strong> and choosing your <strong>Thoughts for Later</strong> note.</li></ol>
        <p>The first time you send something, iPadOS asks for permission. Tap <strong>Always Allow</strong>.</p>
        <label class="f" for="scJ">Journal shortcut name</label><input type="text" id="scJ" value="${esc(S.shortcuts.journal)}">
        <label class="f" for="scT">Thoughts shortcut name</label><input type="text" id="scT" value="${esc(S.shortcuts.thoughts)}">
        <div class="row"><button class="small" id="scSave">Save names</button><button class="small" id="scTest">Send a test to the journal</button><span class="tiny" id="scMsg"></span></div>
      </section>
      <section class="panel"><h2>Back up your progress</h2>
        <p>Your progress lives on this iPad. Copy a backup now and then, and paste it into Apple Notes, so you can restore it if you ever reinstall the app.</p>
        <div class="row"><button class="small" id="bkCopy">Copy backup</button><span class="tiny" id="bkMsg"></span></div>
        <label class="f" for="bkIn">Restore from a backup</label><textarea id="bkIn" style="min-height:90px" placeholder="Paste a backup here"></textarea>
        <div class="row"><button class="small" id="bkRestore">Restore</button></div>
      </section>
      <section class="panel"><h2>About</h2><p>Scripture is from the World English Bible, which is in the public domain. Everything you mark and write stays on this iPad, except what you choose to send to Apple Notes.</p></section>`;
    view.querySelectorAll("[data-size]").forEach(b => b.onclick = () => { S.scale = +b.dataset.size; document.documentElement.style.setProperty("--scale", S.scale); save(); renderSettings(); });
    $("#scSave").onclick = () => { S.shortcuts.journal = $("#scJ").value.trim() || "Tended Journal"; S.shortcuts.thoughts = $("#scT").value.trim() || "Tended Thoughts"; save(); $("#scMsg").textContent = "Saved."; };
    $("#scTest").onclick = () => runShortcut(S.shortcuts.journal, `${long(today())}\nTest from Tended. If you can read this, your journal is connected.`);
    $("#bkCopy").onclick = async () => { try { await navigator.clipboard.writeText("TENDED-BACKUP:" + btoa(unescape(encodeURIComponent(JSON.stringify(S))))); $("#bkMsg").textContent = "Backup copied. Paste it into a note."; } catch (e) { $("#bkMsg").textContent = "Couldn't copy here."; } };
    $("#bkRestore").onclick = () => {
      try { const raw = $("#bkIn").value.trim().replace(/^TENDED-BACKUP:/, ""); const data = JSON.parse(decodeURIComponent(escape(atob(raw))));
        if (!data.done) throw 0; S = Object.assign(fresh(), data); save(); $("#bkIn").value = ""; alertMsg("Progress restored."); }
      catch (e) { alertMsg("That doesn't look like a Tended backup."); }
    };
    const alertMsg = m => { $("#bkMsg").textContent = m; };
  }

  /* ---------- router ---------- */
  async function route() {
    const h = location.hash.slice(1) || "today";
    const tab = h.startsWith("day-") ? "journey" : h.startsWith("bible") || h.startsWith("read-") ? "bible" : h;
    document.querySelectorAll(".nav a").forEach(a => a.classList.toggle("on", a.dataset.tab === tab));
    try {
      if (h === "today") await renderToday();
      else if (h === "journey") renderJourney();
      else if (h.startsWith("day-")) { const e = byId(h.slice(4)); e ? await renderEntry(e, true) : renderJourney(); }
      else if (h === "bible") renderBible();
      else if (h.startsWith("bible-")) renderBible(h.slice(6));
      else if (h.startsWith("read-")) { const [, code, ch] = h.split("-"); await renderChapterReader(code, +ch); }
      else if (h === "settings") renderSettings();
      else await renderToday();
    } catch (err) {
      view.innerHTML = `<div class="panel"><h2>Something went wrong opening this page</h2><p>Check your connection the first time you open Tended, so the Bible text can be saved for offline use. Then try again.</p></div>`;
      console.error(err);
    }
    if (!h.startsWith("read-")) window.scrollTo(0, 0);
  }
  addEventListener("hashchange", route);

  /* Re-open on a new day: if the app was left open overnight, show the new morning. */
  let lastDay = today();
  document.addEventListener("visibilitychange", () => { if (!document.hidden && today() !== lastDay) { lastDay = today(); if ((location.hash || "#today") === "#today") route(); } });

  fetch("data/bible/books.json").then(r => r.json()).then(b => { BOOKS = b; route(); })
    .catch(() => { view.innerHTML = `<div class="panel"><h2>Couldn't load the Bible</h2><p>Open Tended once with an internet connection so it can be saved for offline use.</p></div>`; });

  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
})();
