/* Trainer UI controller: wires a VentEngine.Simulation to the page.

   URL options
     ?scenario=<id>   run one scenario on its own (no course bar, no "next")
     ?course=<id>     run a registered course (default: first registered)
     ?gated=1|0       force sequential unlocking on/off (default: course.gated)
     ?dev=1           show the scenario lab (paste/validate/run scenario JSON)
     ?join=<code>     join a group session (handled by js/session/learner.js)

   window.VentApp is the small API the group-session layer uses (load a scenario at a stage, freeze,
   listen for the team's setting changes).
*/
(function () {
  "use strict";
  const E = window.VentEngine, $ = id => document.getElementById(id);
  const qs = new URLSearchParams(location.search);

  const sim = new E.Simulation();
  const scopes = {
    P: new window.VentScope($("cP"), { min: 0, max: 40, color: "#ffd24a" }),
    F: new window.VentScope($("cF"), { min: -60, max: 60, color: "#4be0c8" }),
    V: new window.VentScope($("cV"), { min: 0, max: 600, color: "#ff7ac2" }),
    M: new window.VentScope($("cM"), { min: 0, max: 10, color: "#ffa94d" })
  };

  /* ---- which scenarios / course are we running? ---- */
  const singleId = qs.get("scenario");
  const course = E.courses[qs.get("course")] || Object.values(E.courses)[0];
  const gated = qs.has("gated") ? qs.get("gated") === "1" : !!(course && course.gated);
  let list = singleId ? [singleId] : (course ? course.scenarios.slice() : Object.keys(E.scenarios));
  if (!singleId) list = list.filter(id => !(E.scenarios[id] || {}).sandbox);   // sandbox is reached via the nav link
  let current = null;           // current scenario object
  let goalEls = [], hintIdx = 0, showReadouts = true;

  let completed = {};
  try { completed = JSON.parse(localStorage.getItem("ventTrainerProgress") || "{}"); } catch (e) { completed = {}; }
  const saveProgress = () => { try { localStorage.setItem("ventTrainerProgress", JSON.stringify(completed)); } catch (e) {} };
  const isUnlocked = i => !gated || i === 0 || !!completed[list[i - 1]];

  /* =========== rendering helpers =========== */
  function buildControls(sc) {
    const box = $("controls"); box.innerHTML = "";
    sim.mode.paramKeys.forEach(key => {
      const def = E.PARAMS[key];
      let cfg = sim.controls[key] || { state: def.optional ? "hidden" : "locked" };
      if (frozen && cfg.state === "adjustable") cfg = { ...cfg, state: "locked" };
      if (cfg.state === "hidden") return;
      const row = document.createElement("div");
      row.className = "row" + (cfg.state === "locked" ? " locked" : "");
      const lab = document.createElement("label"); lab.textContent = def.label; row.appendChild(lab);
      if (def.select) {
        const seg = document.createElement("div"); seg.className = "seg";
        def.select.forEach(([val, txt]) => {
          const b = document.createElement("button"); b.textContent = txt;
          b.className = sim.P[key] === val ? "on" : ""; b.disabled = cfg.state === "locked";
          b.onclick = () => {
            if (cfg.state === "locked") return;
            userSet(key, val);
            seg.querySelectorAll("button").forEach(x => x.classList.remove("on")); b.classList.add("on");
            updateScales();
          };
          seg.appendChild(b);
        });
        row.appendChild(seg);
      } else {
        const inp = document.createElement("input"); inp.type = "range";
        inp.min = cfg.min != null ? cfg.min : def.min; inp.max = cfg.max != null ? cfg.max : def.max;
        inp.step = def.step; inp.value = sim.P[key]; inp.disabled = cfg.state === "locked";
        const num = document.createElement("div"); num.className = "num";
        const span = document.createElement("span"); span.textContent = def.fmt(sim.P[key]);
        num.appendChild(span); num.appendChild(document.createElement("br"));
        const u = document.createElement("small"); u.textContent = def.unit; num.appendChild(u);
        inp.oninput = () => { const v = parseFloat(inp.value); userSet(key, v); span.textContent = def.fmt(v); updateScales(); };
        row.appendChild(inp); row.appendChild(num);
        if (cfg.state === "locked") { const lk = document.createElement("span"); lk.className = "lockicon"; lk.textContent = "🔒"; row.appendChild(lk); }
      }
      box.appendChild(row);
    });
  }

  function buildPatient(sc) {
    const b = $("patientBody"), p = { ...sc.patient, compliance: sim.mech.C, resistance: sim.mech.R };
    if (p.reveal) {
      b.innerHTML = `<div style="font-size:12.5px;color:var(--ink);margin-bottom:8px">${p.label || ""}</div>` +
        `<div class="row" style="margin-bottom:6px"><label>Compliance</label><div class="num" style="flex:1;text-align:left">` +
        `<b>${p.compliance}</b> <small>mL/cmH₂O</small></div></div>` +
        `<div class="row"><label>Resistance</label><div class="num" style="flex:1;text-align:left">` +
        `<b>${p.resistance}</b> <small>cmH₂O/L/s</small></div></div>`;
    } else {
      b.innerHTML = `<div style="font-size:12.5px;color:var(--ink);margin-bottom:6px">${p.label || ""}</div>` +
        `<div style="font-size:12px;color:var(--muted)">Compliance and resistance are hidden — infer them from the scalars.</div>`;
    }
  }

  /* ---- the team's own setting changes: applied at once, reported (debounced) to listeners ---- */
  const changeListeners = [], pendingChange = {};
  function userSet(key, val) {
    const from = sim.P[key];
    sim.setParam(key, val);
    const pc = pendingChange[key] || (pendingChange[key] = { from });
    clearTimeout(pc.timer);
    pc.timer = setTimeout(() => {
      delete pendingChange[key];
      if (pc.from !== sim.P[key]) changeListeners.forEach(fn => fn({ key, from: pc.from, to: sim.P[key], t: sim.t, stage: sim.stageIdx }));
    }, 700);
  }

  const staged = () => !!(current && current.stages && current.stages.length);
  const curHints = () => (sim.stage && sim.stage.hints) || current.hints || [];
  const curTeach = () => (sim.stage && sim.stage.teach) || current.teach || "";

  function esc(t) { return String(t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c])); }
  /** Stage brief: paragraphs separated by blank lines, **bold**, lines starting with "- " as bullets. */
  function briefHtml(t) {
    return esc(t).split(/\n\s*\n/).map(par => {
      const lines = par.split("\n");
      if (lines.every(l => /^\s*- /.test(l))) return "<ul>" + lines.map(l => "<li>" + l.replace(/^\s*- /, "") + "</li>").join("") + "</ul>";
      return "<p>" + par.replace(/\n/g, "<br>") + "</p>";
    }).join("").replace(/\*\*(.+?)\*\*/g, "<b>$1</b>");
  }
  function buildCase(flash) {
    const st = sim.stage, box = $("casePanel");
    box.style.display = st && (st.brief || st.data) ? "block" : "none";    // stages without case text keep the one-line stage bar
    if (!st) return;
    $("caseStage").textContent = "Stage " + (sim.stageIdx + 1) + " of " + current.stages.length;
    $("caseName").textContent = st.name || "";
    $("caseBrief").innerHTML = st.brief ? briefHtml(st.brief) : "";
    $("caseData").innerHTML = (st.data || []).map(d => `<tr><td>${esc(d.label)}</td><td class="v">${esc(d.value)}${d.unit ? " " + esc(d.unit) : ""}</td></tr>`).join("");
    if (flash) { box.classList.add("flash"); setTimeout(() => box.classList.remove("flash"), 2500); }
  }
  function toast(msg) { const t = $("toast"); t.textContent = msg; t.classList.add("show"); clearTimeout(toast.tm); toast.tm = setTimeout(() => t.classList.remove("show"), 4000); }

  function buildGoals() {
    const box = $("goals"); box.innerHTML = ""; goalEls = [];
    sim.goals.forEach(g => {
      const el = document.createElement("div"); el.className = "g";
      const mark = document.createElement("div"); mark.className = "mark";
      const txt = document.createElement("div"); txt.className = "txt"; txt.textContent = E.goalText(g);
      const curv = document.createElement("div"); curv.className = "cur";
      el.appendChild(mark); el.appendChild(txt); el.appendChild(curv); box.appendChild(el);
      goalEls.push({ el, mark, curv });
    });
  }

  /** Raise a scope's top if the trace would clip (e.g. stacked breaths). The raised top holds until a setting changes or reset. */
  const scaleFloor = { P: 0, V: 0 };
  function grow(scope, v, step, labelId, key) {
    if (v <= scope.max) return;
    scope.max = scaleFloor[key] = Math.ceil(v * 1.15 / step) * step; $(labelId).textContent = scope.max;
  }
  function updateScales(keepGrown) {
    if (!keepGrown) { scaleFloor.P = 0; scaleFloor.V = 0; }
    const s = sim.suggestedScales(), vmax = Math.max(s.vmax, scaleFloor.V), pmax = Math.max(s.pmax, scaleFloor.P);
    scopes.V.max = vmax; $("vTop").textContent = vmax;
    scopes.P.max = pmax; $("pTop").textContent = pmax;
    scopes.F.max = s.fmax; scopes.F.min = -s.fmax; $("fTop").textContent = "±" + s.fmax;
    scopes.P.min = sim.hasEffort ? -10 : 0;                      // effort can pull airway pressure below zero
    scopes.M.max = Math.max(10, Math.ceil(sim.effort.peak * 1.3 / 5) * 5); $("mTop").textContent = scopes.M.max;
  }

  function refreshMonitors() {
    if (!sim.mon || sim.hasVitals) return;
    $("monEtco2").textContent = sim.EtCO2.toFixed(0);
    $("monSpo2").textContent = sim.SpO2.toFixed(0);
    $("monSpo2Box").classList.toggle("alarm", sim.SpO2 < 90);
    $("monCo2Box").classList.toggle("alarm", sim.EtCO2 > 60 || sim.EtCO2 < 25);
  }

  function renderTabs() {
    const bar = $("coursebar");
    bar.classList.toggle("single", !!singleId);
    bar.querySelector(".brand").innerHTML =
      (singleId ? "Ventilation Trainer" : (course ? course.title : "Ventilation Trainer")) +
      (course && course.subtitle && !singleId ? ` <small>· ${course.subtitle}</small>` : "");
    bar.querySelectorAll(".tab").forEach(t => t.remove());
    list.forEach((id, i) => {
      const sc = E.scenarios[id]; if (!sc) return;
      if (sc.sandbox && !singleId) return;       // reached through the nav link instead
      const t = document.createElement("div"), unlocked = isUnlocked(i), done = !!completed[id];
      t.className = "tab" + (id === (current && current.id) ? " active" : "") + (done ? " done pass" : "") + (unlocked ? "" : " locked");
      t.innerHTML = `<span class="n">${done ? "" : i + 1}</span><span>${sc.title.split(":")[0]}</span>`;
      if (unlocked) t.onclick = () => load(id);
      bar.appendChild(t);
    });
    // navigation between the course and the sandbox / single-scenario views
    let nav = bar.querySelector(".navlink");
    if (!nav) { nav = document.createElement("a"); nav.className = "navlink"; }
    if (singleId) { nav.textContent = "← All scenarios"; nav.href = location.pathname; nav.style.display = ""; }
    else if (E.scenarios.sandbox) { nav.textContent = "Sandbox →"; nav.href = "?scenario=sandbox"; nav.style.display = ""; }
    else nav.style.display = "none";
    bar.appendChild(nav);
  }

  /* ---- sandbox: live patient / gas-model / monitor controls ---- */
  function sbSlider(box, label, unit, min, max, step, value, onInput) {
    const row = document.createElement("div"); row.className = "row";
    const lab = document.createElement("label"); lab.textContent = label;
    const inp = document.createElement("input"); inp.type = "range"; inp.min = min; inp.max = max; inp.step = step; inp.value = value;
    const num = document.createElement("div"); num.className = "num";
    const span = document.createElement("span"); span.textContent = value;
    const u = document.createElement("small"); u.textContent = unit;
    num.appendChild(span); num.appendChild(document.createElement("br")); num.appendChild(u);
    inp.oninput = () => { const v = parseFloat(inp.value); span.textContent = v; onInput(v); };
    row.appendChild(lab); row.appendChild(inp); row.appendChild(num); box.appendChild(row);
    return { inp, span };
  }
  function sbCheck(box, label, checked, onChange, withSlider) {
    const wrap = document.createElement("div"); wrap.className = "chk";
    const cb = document.createElement("input"); cb.type = "checkbox"; cb.checked = checked;
    const lab = document.createElement("span"); lab.textContent = label;
    wrap.appendChild(cb); wrap.appendChild(lab);
    cb.onchange = () => onChange(cb.checked);
    box.appendChild(wrap); return { cb, wrap };
  }
  function sbHeading(box, t) { const h = document.createElement("h3"); h.textContent = t; box.appendChild(h); }

  function buildSandbox(sc) {
    const panel = $("sandboxPanel"), box = $("sandboxBody");
    panel.style.display = sc.sandbox ? "block" : "none";
    box.innerHTML = ""; if (!sc.sandbox) return;
    const sp = sim.vitalSpec;

    sbHeading(box, "Patient");
    sbSlider(box, "Compliance", "mL/cmH₂O", 2, 100, 1, sim.mech.C, v => sim.setPatient({ compliance: v }));
    sbSlider(box, "Resistance", "cmH₂O/L/s", 2, 150, 1, sim.mech.R, v => sim.setPatient({ resistance: v }));
    sbSlider(box, "Weight", "kg", 1, 60, 1, sim.weight, v => sim.setPatient({ weightKg: v }));
    if (sim.mon) sbSlider(box, "Shunt", "%", 0, 60, 1, Math.round(sim.mon.shunt * 100), v => sim.setMonitoring({ shunt: v / 100 }));
    sbHeading(box, "Patient effort");
    sbSlider(box, "Effort", "cmH₂O", 0, 20, 0.5, sim.effort.peak, v => { sim.setPatient({ effort: v }); updateScales(); });
    sbSlider(box, "Patient rate", "/min", 4, 60, 1, sim.effort.rate, v => sim.setPatient({ spontRate: v }));
    sbSlider(box, "Neural Ti", "s", 0.2, 3, 0.1, sim.effort.ti, v => sim.setPatient({ neuralTi: v }));

    sbHeading(box, "Monitor");
    const rrow = document.createElement("div"); rrow.className = "row";
    const rl = document.createElement("label"); rl.textContent = "Rhythm";
    const sel = document.createElement("select"); sel.style.flex = "1 1 auto";
    Object.keys(E.RHYTHMS).forEach(k => { const o = document.createElement("option"); o.value = k; o.textContent = E.RHYTHMS[k].label; sel.appendChild(o); });
    sel.value = sp.rhythm; sel.onchange = () => sim.setVitals({ rhythm: sel.value });
    rrow.appendChild(rl); rrow.appendChild(sel); box.appendChild(rrow);
    sbSlider(box, "Heart rate", "/min", 20, 300, 1, Math.round(sp.hr), v => sim.setVitals({ hr: v }));
    sbSlider(box, "Systolic", "mmHg", 40, 220, 1, Math.round(sp.sbp), v => sim.setVitals({ sbp: v }));
    sbSlider(box, "Diastolic", "mmHg", 20, 140, 1, Math.round(sp.dbp), v => sim.setVitals({ dbp: v }));
    sbCheck(box, "Couple HR / BP to the patient model", !!sp.coupling, on => sim.setVitals({ coupling: on }));
    sbCheck(box, "No pulse (PEA)", sp.perfusing === false, on => sim.setVitals({ perfusing: on ? false : null }));

    sbHeading(box, "Override model values");
    [["spo2", "Force SpO₂", "%", 40, 100, 98], ["etco2", "Force EtCO₂", "mmHg", 0, 100, 38]].forEach(([key, label, unit, lo, hi, def]) => {
      const forced = typeof sp[key] === "number";
      const s = sbSlider(box, label.replace("Force ", ""), unit, lo, hi, 1, forced ? sp[key] : def, v => { if (cb.cb.checked) sim.setVitals({ [key]: v }); });
      const cb = sbCheck(box, label + " instead of the model", forced, on => sim.setVitals({ [key]: on ? parseFloat(s.inp.value) : (sim.mon ? "model" : def) }));
    });
  }

  function showStage(announce) {
    const st = sim.stage, bar = $("stageBar");
    if (!st || st.brief || st.data) { bar.style.display = "none"; return; }   // staged cases show the case panel instead
    bar.style.display = "block";
    $("stageName").textContent = "Stage " + (sim.stageIdx + 1) + "/" + current.stages.length + " · " + (st.name || "");
    $("stageMsg").textContent = st.message || "";
    if (announce) { bar.style.borderLeftColor = "var(--p)"; setTimeout(() => { bar.style.borderLeftColor = ""; }, 2500); }
  }

  /* =========== engine events =========== */
  sim.on("trigger", ({ kind, t }) => {
    if (!sim.hasEffort) return;
    const col = kind === "patient" ? "#5cc8ff" : "#9aa7b4", tag = kind === "patient" ? "T" : "Tt";
    scopes.P.mark(t, col, tag); scopes.F.mark(t, col);
  });
  sim.on("cycle", ({ t }) => { if (sim.hasEffort) { scopes.P.mark(t, "#ff9a6b", "C"); scopes.F.mark(t, "#ff9a6b"); } });
  let stageEntryP = null, session = null, frozen = false;
  sim.on("stage", ({ index, stage }) => {
    stageEntryP = { ...sim.P };
    showStage(true); buildPatient(current); buildCase(true); buildControls(current); buildGoals();
    hintIdx = 0; $("hints").innerHTML = ""; $("hintBtn").textContent = "Show a hint";
    $("banner").classList.remove("show"); $("stageNextBtn").style.display = "none"; $("waitNote").style.display = "none";
    $("status").textContent = ""; updateScales();
    if (staged()) {
      toast("Stage " + (index + 1) + ": " + (stage.name || "new information"));
      if (document.body.dataset.mtab !== "case") $("caseDot").classList.add("on");
    }
  });
  sim.on("breath", ({ out, grade }) => {
    if (showReadouts) {
      const f = (v, d) => v != null ? v.toFixed(d) : "–";
      $("roPIP").textContent = f(out.PIP, 0);
      $("roPplat").textContent = f(out.Pplat, 0);
      $("roPmean").textContent = f(out.Pmean, 0);
      $("roVt").textContent = f(out.exhaledVt, 0);
      $("roMV").textContent = f(out.MV, 2);
      $("roIE").textContent = out.IE;
      $("roTau").textContent = f(out.tau, 2);
      const tp = sim.P.PEEP + out.autoPEEP;
      $("roPEEP").textContent = tp.toFixed(0) + (out.autoPEEP > 0.5 ? " (" + out.autoPEEP.toFixed(0) + " auto)" : "");
      $("roPeepBox").classList.toggle("alert", out.autoPEEP > 1);
      if (sim.hasEffort) {
        $("roRRt").textContent = f(out.rateTotal, 0);
        $("roAssist").textContent = (out.assistFrac * 100).toFixed(0);
        $("roMiss").textContent = out.ineffective; $("roMissBox").classList.toggle("alert", out.ineffective > 0);
        $("roDbl").textContent = out.doubleTrig;  $("roDblBox").classList.toggle("alert", out.doubleTrig > 0);
        const sync = out.cycleDelay;
        const ventTi = sim.timing().insp;
        $("roNti").textContent = out.neuralTi == null ? "–" : out.neuralTi.toFixed(1) + " / " + ventTi.toFixed(1);
        $("roNtiSync").textContent = sync == null ? "" : Math.abs(sync) < 0.05 ? "· in sync" : "· ends " + Math.abs(sync).toFixed(1) + " s " + (sync < 0 ? "early" : "late");
        $("roNtiBox").classList.toggle("alert", sync != null && Math.abs(sync) > 0.3);
      }
    }
    grade.results.forEach((r, i) => {
      const ge = goalEls[i]; if (!ge) return;
      ge.el.classList.toggle("pass", r.pass && grade.stable);
      ge.el.classList.toggle("fail", !r.pass && grade.stable);
      ge.mark.textContent = grade.stable ? (r.pass ? "✓" : "✕") : "";
      ge.curv.textContent = showReadouts && r.value != null ? Math.round(r.value * 100) / 100 : "";
    });
    const st = $("status");
    if (grade.status === "stabilizing") { st.className = "status stab"; st.textContent = "stabilizing…"; }
    else if (grade.allPass) { st.className = "status win"; st.textContent = "All targets met — hold steady…"; }
    else { st.className = "status"; st.textContent = "Adjust settings to meet the targets."; }
    updateScales(true);
  });

  sim.on("complete", ({ out }) => {
    const id = current.id;
    if (staged()) {
      const last = sim.stageIdx >= current.stages.length - 1;
      $("bannerTitle").textContent = last ? "Case complete ✓" : "Stage " + (sim.stageIdx + 1) + " complete ✓";
      $("banner").classList.add("show"); $("bannerTeach").textContent = " " + curTeach();
      const instr = sim.stage && sim.stage.until === "instructor";
      if (!last && instr && !session) { $("stageNextBtn").style.display = "block"; }
      if (!last && instr && session) { $("waitNote").style.display = "block"; }
      if (last) { completed[id] = true; saveProgress(); renderTabs(); showNext(); }
      return;
    }
    showNext();
    if (completed[id]) return;
    completed[id] = true; saveProgress();
    $("banner").classList.add("show"); $("bannerTeach").textContent = " " + (current.teach || "");
    renderTabs();
    try { window.parent.postMessage({ type: "scenarioComplete", id, settings: { ...sim.P }, outcomes: { ...out } }, "*"); } catch (e) {}
    console.log("scenarioComplete", id, { ...sim.P }, { ...out });
  });

  sim.on("reset", () => {
    Object.values(scopes).forEach(s => s.reset());
    refreshMonitors(); updateScales(); window.VentMonitorUI.reset(); showStage(false); buildPatient(current); buildCase(false);
    stageEntryP = { ...sim.P };
    goalEls.forEach(ge => { ge.el.classList.remove("pass", "fail"); ge.mark.textContent = ""; ge.curv.textContent = ""; });
    $("status").textContent = "";
  });

  function showNext() {
    const btn = $("nextBtn"), i = list.indexOf(current.id);
    if (singleId || list.length < 2) { btn.style.display = "none"; return; }
    btn.style.display = "block";
    if (i < list.length - 1) { btn.textContent = "Next scenario →"; btn.onclick = () => load(list[i + 1]); }
    else { btn.textContent = "🎉 Series complete — restart"; btn.onclick = () => load(list[0]); }
  }

  /* =========== load a scenario =========== */
  function load(id) {
    current = E.scenarios[id];
    sim.load(current);
    showReadouts = !current.display || current.display.showReadouts !== false;
    hintIdx = 0; $("hints").innerHTML = ""; $("hintBtn").textContent = "Show a hint";
    $("scTitle").textContent = current.title;
    $("scDesc").textContent = current.desc || "";
    const dd = $("scDiff"); dd.innerHTML = "";
    for (let k = 1; k <= 4; k++) { const d = document.createElement("span"); d.className = "dot" + (k <= (current.difficulty || 1) ? " on" : ""); dd.appendChild(d); }
    const ob = $("scObj"); ob.innerHTML = "";
    (current.objectives || []).forEach(o => { const li = document.createElement("li"); li.textContent = o; ob.appendChild(li); });
    $("modeTitle").textContent = sim.mode.label;
    buildPatient(current); buildControls(current); buildGoals(); buildSandbox(current); buildCase(false);
    stageEntryP = { ...sim.P };
    $("stageNextBtn").style.display = "none"; $("waitNote").style.display = "none"; $("bannerTitle").textContent = "Scenario complete ✓";
    $("scopeM").style.display = sim.hasEffort ? "block" : "none";
    document.querySelectorAll(".effortro").forEach(el => { el.style.display = sim.hasEffort ? "" : "none"; });
    const sb = !!current.sandbox;
    $("patientPanel").style.display = sb ? "none" : "block";
    $("gradingPanel").style.display = sb ? "none" : "block";
    $("hintBtn").style.display = sb ? "none" : "block";
    document.querySelector(".btns").style.gridTemplateColumns = sb ? "1fr" : "";
    $("readoutWrap").style.display = showReadouts ? "block" : "none";
    $("readoutHidden").style.display = showReadouts ? "none" : "block";
    $("banner").classList.remove("show");
    $("nextBtn").style.display = "none";
    $("monitorWrap").style.display = (sim.mon && !sim.hasVitals) ? "block" : "none";
    window.VentMonitorUI.load(sim); showStage(false);
    refreshMonitors(); updateScales(); renderTabs(); $("status").textContent = "";
    Object.values(scopes).forEach(s => s.reset());
  }

  /* =========== main loop =========== */
  let lastTs = 0;
  function frame(ts) {
    if (!lastTs) lastTs = ts;
    let dt = (ts - lastTs) / 1000; lastTs = ts;
    if (dt > 0.1) dt = 0.1;
    if (frozen || !current) { requestAnimationFrame(frame); return; }
    sim.advance(dt, s => { grow(scopes.P, s.paw, 10, "pTop", "P"); grow(scopes.V, s.V, 50, "vTop", "V");
      scopes.P.push(s.t, s.paw); scopes.F.push(s.t, s.flow * 60); scopes.V.push(s.t, s.V);
      if (sim.hasEffort) scopes.M.push(s.t, s.pmus); window.VentMonitorUI.sample(s); });
    refreshMonitors(); window.VentMonitorUI.refresh(sim);
    requestAnimationFrame(frame);
  }

  $("hintBtn").onclick = () => {
    const hints = curHints();
    if (hintIdx >= hints.length) return;
    const d = document.createElement("div"); d.className = "hint"; d.textContent = "💡 " + hints[hintIdx];
    $("hints").appendChild(d); hintIdx++;
    $("hintBtn").textContent = hintIdx >= hints.length ? "No more hints" : `Show a hint (${hints.length - hintIdx} left)`;
  };
  $("resetBtn").onclick = () => {
    if (staged() && stageEntryP) {           // in a staged case, "reset" means back to the settings this stage started with
      Object.keys(stageEntryP).forEach(k => { if (sim.P[k] !== stageEntryP[k]) userSet(k, stageEntryP[k]); });
      buildControls(current); updateScales(); return;
    }
    sim.resetSettings(); buildControls(current); buildSandbox(current);
  };
  $("stageNextBtn").onclick = () => sim.advanceStage();

  /* ---- phone tabs ---- */
  function setTab(tab) {
    document.body.dataset.mtab = tab;
    document.querySelectorAll("#mtabs button").forEach(b => b.classList.toggle("on", b.dataset.tab === tab));
    if (tab === "case") $("caseDot").classList.remove("on");
    window.scrollTo(0, 0);
    Object.values(scopes).forEach(sc => sc.resize && sc.resize());
  }
  document.querySelectorAll("#mtabs button").forEach(b => { b.onclick = () => setTab(b.dataset.tab); });
  document.body.dataset.mtab = "vent";

  /* ---- freeze (debrief): the simulation pauses and controls lock ---- */
  function setFrozen(on, title, msg) {
    frozen = !!on;
    $("freeze").style.display = frozen ? "flex" : "none";
    $("freezeTitle").textContent = title || "Debrief";
    $("freezeMsg").textContent = msg || "Eyes on the main screen.";
    buildControls(current);
  }

  /* =========== scenario lab (?dev=1) =========== */
  if (qs.get("dev") === "1") {
    $("devPanel").style.display = "block";
    const msgs = $("devMsgs");
    $("devLoad").onclick = () => {
      msgs.innerHTML = "";
      const add = (cls, t) => { const d = document.createElement("div"); d.className = cls; d.textContent = t; msgs.appendChild(d); };
      let sc;
      try { sc = JSON.parse($("devJson").value); } catch (e) { add("err", "JSON parse error: " + e.message); return; }
      const v = E.validateScenario(sc);
      v.errors.forEach(e => add("err", "✕ " + e)); v.warnings.forEach(w => add("warn", "! " + w));
      if (v.errors.length) return;
      E.registerScenario(sc); list = [sc.id]; load(sc.id);
      add("okm", "✓ Loaded '" + sc.id + "'.");
      if (sc.solution) {
        const r = E.runHeadless(sc, { settings: sc.solution, maxSeconds: 900 });
        add(r.complete ? "okm" : "err", (r.complete ? "✓ Reference solution completes the scenario (" : "✕ Reference solution does NOT complete it (") + r.t.toFixed(0) + " s simulated).");
      }
    };
    $("devCopy").onclick = () => { if (current) { $("devJson").value = JSON.stringify(current, null, 2); } };
  }

  /* =========== API for the group-session layer =========== */
  window.VentApp = {
    sim,
    get scenario() { return current; },
    /** Load a scenario for a session: at stage `stage`, optionally restoring saved settings. */
    loadSession(id, opts) {
      opts = opts || {};
      list = [id]; load(id);
      if (opts.stage > 0) sim.gotoStage(opts.stage, { announce: false, fromInitial: true });
      if (opts.settings) Object.assign(sim.P, opts.settings);
      stageEntryP = opts.entrySettings ? { ...opts.entrySettings } : { ...sim.P };
      buildControls(current); buildGoals(); buildCase(false); showStage(false); updateScales();
      Object.values(scopes).forEach(sc => sc.reset());
    },
    gotoStage(i) { if (i !== sim.stageIdx) sim.gotoStage(i); },
    get stageEntrySettings() { return stageEntryP; },
    setFrozen,
    setSession(info) {              // info: {code, team, online} or null
      session = info;
      const bar = $("sessionBar");
      if (!info) { bar.style.display = "none"; return; }
      bar.style.display = "flex";
      bar.innerHTML = `<span>Session <b>${esc(info.code)}</b></span><span>Team <b>${esc(info.team || "–")}</b></span>` +
        `<span class="${info.online ? "live" : "off"}">${info.online ? "● connected" : "● offline — your work is saved; reconnecting…"}</span>`;
      $("coursebar").style.display = "none";
    },
    onChange(fn) { changeListeners.push(fn); },
    on(evt, fn) { sim.on(evt, fn); },
    toast
  };

  /* =========== init =========== */
  if (qs.has("join")) { requestAnimationFrame(frame); window.ventSim = sim; return; }   // session layer loads the scenario
  const first = singleId || (list.find((id, i) => isUnlocked(i)) || list[0]);
  if (!E.scenarios[first]) { document.body.insertAdjacentHTML("afterbegin", `<p style="padding:20px;color:#ff6b6b">Unknown scenario '${first}'. Registered: ${Object.keys(E.scenarios).join(", ")}</p>`); return; }
  load(first);
  requestAnimationFrame(frame);
  window.ventSim = sim;     // handy for console experiments
})();
