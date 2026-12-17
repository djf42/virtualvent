/* Instructor console for group sessions (instructor.html).

   Creates a session, shows the join QR code, releases stages, freezes teams for the debrief, reveals results,
   and shows every team's status privately. In the debrief it compares teams side by side, lists what each team
   changed, and replays any team's ventilator: the engine is deterministic, so the team's settings and stage
   are enough to redraw their waveforms here — nothing is streamed from the phones. */
(function () {
  "use strict";
  const E = window.VentEngine, ST = window.SessionTransport, $ = id => document.getElementById(id);
  const T = ST.create();
  const esc = t => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const qs = new URLSearchParams(location.search);
  let code = null, sc = null, control = { stage: 0 }, teams = {}, logs = {}, view = "teams", replayId = null;
  const HIST_KEY = "ventInstructorSessions";

  /* ---------------- setup ---------------- */
  $("transportBadge").textContent = T.kind === "firebase" ? "Firebase" : "Local test mode · this browser only";
  $("transportBadge").className = "ibadge " + (T.kind === "firebase" ? "ok" : "warn");
  const defaultJoin = location.href.replace(/[?#].*$/, "").replace(/instructor\.html$/, "index.html");
  $("joinBase").value = localStorage.getItem("ventJoinBase") || defaultJoin;

  const ids = Object.keys(E.scenarios).filter(id => !E.scenarios[id].sandbox);
  ids.sort((a, b) => (+!E.scenarios[a].stages - +!E.scenarios[b].stages) || a.localeCompare(b));
  ids.forEach(id => { const s = E.scenarios[id], o = document.createElement("option"); o.value = id;
    o.textContent = s.title + (s.stages ? "  (" + s.stages.length + " stages)" : ""); $("scSelect").appendChild(o); });
  const showInfo = () => {
    const s = E.scenarios[$("scSelect").value];
    $("scInfo").innerHTML = esc(s.desc || "") + (s.stages ? "<ol>" + s.stages.map(st => "<li>" + esc(st.name || "") + (st.until === "instructor" ? "" : st.until ? " <span class='muted'>(advances automatically)</span>" : "") + "</li>").join("") + "</ol>" : "");
  };
  $("scSelect").onchange = showInfo; showInfo();

  const pastSessions = () => { try { return JSON.parse(localStorage.getItem(HIST_KEY) || "[]"); } catch (e) { return []; } };
  function renderResume() {
    const h = pastSessions().filter(x => Date.now() - x.createdAt < 3 * 86400e3 && x.kind === T.kind);
    $("resumePanel").style.display = h.length ? "block" : "none";
    $("resumeList").innerHTML = h.map(x => `<div class="resrow"><b>${esc(x.code)}</b> ${esc((E.scenarios[x.scenarioId] || {}).title || x.scenarioId)} <span class="muted">${new Date(x.createdAt).toLocaleString()}</span> <button class="btn" data-code="${esc(x.code)}" style="width:auto">Resume</button></div>`).join("");
    $("resumeList").querySelectorAll("[data-code]").forEach(b => { b.onclick = () => resume(b.dataset.code); });
  }

  async function ready() {
    try { await T.init(); }
    catch (e) { $("setupMsg").textContent = "Could not connect to Firebase: " + (e.message || e); $("startBtn").disabled = true; return false; }
    renderResume();
    if (qs.get("session")) resume(qs.get("session").toUpperCase());
    return true;
  }

  $("startBtn").onclick = async () => {
    const scenarioId = $("scSelect").value;
    localStorage.setItem("ventJoinBase", $("joinBase").value.trim());
    let c = null;
    for (let i = 0; i < 8 && !c; i++) { const k = ST.newCode(4); if (!(await T.get("sessions/" + k + "/meta"))) c = k; }
    if (!c) { $("setupMsg").textContent = "Could not find a free session code; try again."; return; }
    const s = E.scenarios[scenarioId];
    await T.set("sessions/" + c + "/meta", { scenarioId, title: s.title, instructorUid: T.uid, createdAt: T.timestamp() });
    await T.set("sessions/" + c + "/control", { stage: 0, frozen: false, reveal: false, ended: false, releasedAt: T.timestamp() });
    const h = pastSessions(); h.unshift({ code: c, scenarioId, createdAt: Date.now(), kind: T.kind });
    localStorage.setItem(HIST_KEY, JSON.stringify(h.slice(0, 20)));
    openSession(c, scenarioId);
  };

  async function resume(c) {
    const meta = await T.get("sessions/" + c + "/meta");
    if (!meta) { $("setupMsg").textContent = "Session " + c + " no longer exists."; return; }
    if (meta.instructorUid !== T.uid) { $("setupMsg").textContent = "Session " + c + " was started from another browser; it can only be controlled there."; return; }
    openSession(c, meta.scenarioId);
  }

  /* ---------------- live session ---------------- */
  function joinUrl() {
    const b = ($("joinBase").value.trim() || defaultJoin);
    return b + (b.includes("?") ? "&" : "?") + "join=" + code + (T.kind === "local" ? "&transport=local" : "");
  }
  function qrSvg(text, cell) {
    const q = window.qrcode(0, "M"); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: cell, margin: 2, scalable: true });
  }

  function openSession(c, scenarioId) {
    code = c; sc = E.scenarios[scenarioId];
    if (!sc) { $("setupMsg").textContent = "Scenario '" + scenarioId + "' is not loaded on this page."; return; }
    rememberInUrl(c);
    $("setup").style.display = "none"; $("live").style.display = "flex";
    $("codeBadge").style.display = ""; $("codeBadge").textContent = "Session " + c + " · " + sc.title;
    $("codeTxt").textContent = c; $("joinUrl").textContent = joinUrl();
    $("qrBox").innerHTML = qrSvg(joinUrl(), 6);
    T.on("sessions/" + c + "/control", v => { control = v || { stage: 0 }; renderControl(); renderAll(); });
    T.on("sessions/" + c + "/teams", v => { teams = v || {}; renderAll(); });
    T.on("sessions/" + c + "/log", v => { logs = v || {}; if (view === "debrief") renderDebrief(); });
    setInterval(renderAll, 5000);          // keeps "last seen" ages fresh
  }
  function rememberInUrl(c) { try { const u = new URL(location.href); u.searchParams.set("session", c); history.replaceState(null, "", u); } catch (e) {} }

  const setControl = patch => T.update("sessions/" + code + "/control", patch);
  const nStages = () => (sc.stages ? sc.stages.length : 1);
  function renderControl() {
    const i = control.stage || 0, st = sc.stages && sc.stages[i];
    $("stageTitle").textContent = sc.stages ? "Stage " + (i + 1) + " of " + nStages() + (st.name ? " · " + st.name : "") : sc.title;
    $("stageBrief").innerHTML = st ? esc(st.brief || st.message || "") + (st.data ? "<table class='casedata'>" + st.data.map(d => `<tr><td>${esc(d.label)}</td><td class='v'>${esc(d.value)} ${esc(d.unit || "")}</td></tr>`).join("") + "</table>" : "") : esc(sc.desc || "");
    $("prevStage").disabled = i <= 0;
    $("nextStage").disabled = i >= nStages() - 1;
    const nx = sc.stages && sc.stages[i + 1];
    $("nextInfo").textContent = nx ? "Next: " + (nx.name || "stage " + (i + 2)) + (nx.settings ? " (resets some ventilator settings)" : "") : sc.stages ? "This is the last stage." : "Single-stage scenario.";
    $("freezeBtn").textContent = control.frozen ? "Unfreeze teams" : "Freeze teams for debrief";
    $("freezeBtn").classList.toggle("primary", !!control.frozen);
    $("revealBtn").textContent = control.reveal ? "Hide results from teams" : "Show all results to teams";
    $("revealBtn").classList.toggle("primary", !!control.reveal);
    $("classState").textContent = control.ended ? "Session ended." : [control.frozen ? "Teams frozen" : "Teams working", control.reveal ? "results visible to teams" : "results private"].join(" · ");
  }
  $("nextStage").onclick = () => { if ((control.stage || 0) < nStages() - 1) setControl({ stage: (control.stage || 0) + 1, frozen: false, reveal: false, releasedAt: T.timestamp() }); };
  $("prevStage").onclick = () => {
    if ((control.stage || 0) <= 0) return;
    if (confirm("Go back a stage? Teams' ventilators will be reset to that stage's starting settings.")) setControl({ stage: control.stage - 1, frozen: false, reveal: false, releasedAt: T.timestamp() });
  };
  $("freezeBtn").onclick = () => setControl({ frozen: !control.frozen, freezeMsg: $("freezeMsg").value.trim() || null });
  $("revealBtn").onclick = () => setControl({ reveal: !control.reveal });
  $("endBtn").onclick = () => { if (confirm("End the session for all teams?")) setControl({ ended: true, frozen: true }); };
  document.querySelectorAll(".itabs button").forEach(b => { b.onclick = () => {
    view = b.dataset.v; document.querySelectorAll(".itabs button").forEach(x => x.classList.toggle("on", x === b));
    $("vTeams").style.display = view === "teams" ? "" : "none"; $("vDebrief").style.display = view === "debrief" ? "" : "none";
    renderAll();
  }; });
  $("qrFull").onclick = $("qrBox").onclick = () => {
    $("qrBig").innerHTML = qrSvg(joinUrl(), 12); $("qrBigCode").textContent = code; $("qrBigUrl").textContent = joinUrl();
    $("qrFullOv").style.display = "flex";
  };
  $("qrFullOv").onclick = () => { $("qrFullOv").style.display = "none"; };

  /* ---------------- team status ---------------- */
  const teamList = () => Object.entries(teams).map(([id, t]) => ({ id, ...t }))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
  const goalsNow = () => ((sc.stages && sc.stages[control.stage || 0] && sc.stages[control.stage || 0].goals) || sc.goals || []);
  const visibleKeys = () => {
    const ctl = { ...(sc.controls || {}), ...((sc.stages && sc.stages[control.stage || 0] && sc.stages[control.stage || 0].controls) || {}) };
    return E.modes[sc.mode || "VC"].paramKeys.filter(k => ctl[k] && ctl[k].state !== "hidden");
  };
  const fmtP = (k, v) => { const d = E.PARAMS[k]; return v == null ? "–" : d.fmt ? d.fmt(v) : v; };
  const ago = ms => { const s = Math.round((Date.now() - ms) / 1000); return s < 60 ? s + " s ago" : Math.round(s / 60) + " min ago"; };
  function stageLog(id) {
    const l = logs[id] || {};
    return Object.values(l).filter(x => x.stage === (control.stage || 0)).sort((a, b) => (a.at || 0) - (b.at || 0));
  }

  function renderAll() {
    if (!code) return;
    const list = teamList();
    $("teamCount").textContent = list.length ? "(" + list.length + ")" : "";
    $("noTeams").style.display = list.length ? "none" : "block";
    if (view === "teams") renderTiles(list); else renderDebrief();
  }

  function renderTiles(list) {
    const goals = goalsNow(), keys = visibleKeys();
    const names = {}; list.forEach(t => { names[t.name] = (names[t.name] || 0) + 1; });
    $("tiles").innerHTML = list.map(t => {
      const stale = !t.online || (t.lastSeen && Date.now() - t.lastSeen > 15000);
      const behind = t.stage != null && t.stage !== (control.stage || 0);
      const lg = stageLog(t.id), last = lg[lg.length - 1];
      const st = t.complete ? ["done", "✓ Targets met"] : t.status === "met" ? ["met", "Targets met — holding"] : t.status === "stabilizing" ? ["stab", "Stabilizing"] : ["work", "Working"];
      const o = t.out || {};
      return `<div class="tile ${stale ? "stale" : ""}" data-id="${esc(t.id)}">
        <div class="thead"><span class="dot ${stale ? "off" : "on"}"></span><b>${esc(t.name)}</b>${names[t.name] > 1 ? " <span class='warnt'>duplicate name</span>" : ""}
          <span class="tstat ${st[0]}">${st[1]}</span></div>
        ${behind ? `<div class="warnt">on stage ${t.stage + 1}</div>` : ""}
        <div class="tgoals">${goals.map((g, i) => { const r = t.goals && t.goals[i]; return `<span class="gp ${ST.goalClass(r)}" title="${esc(E.goalText(g))}">${!r || r.stable === false ? "…" : r.pass ? "✓" : "✕"} ${esc(shortLabel(g.metric))} ${r && r.value != null ? Math.round(r.value * 10) / 10 : ""}</span>`; }).join("")}</div>
        <div class="tset">${keys.map(k => `<span>${esc(E.PARAMS[k].label.replace(/\.$/, ""))} <b>${esc(fmtP(k, t.settings && t.settings[k]))}</b></span>`).join("")}</div>
        <div class="tout">${o.exhaledVt != null ? `Vt <b>${Math.round(o.exhaledVt)}</b>` : ""} ${o.PIP != null ? `PIP <b>${Math.round(o.PIP)}</b>` : ""} ${o.Pplat != null ? `Pplat <b>${Math.round(o.Pplat)}</b>` : ""} ${o.etco2 != null ? `EtCO₂ <b>${Math.round(o.etco2)}</b>` : ""} ${o.spo2 != null ? `SpO₂ <b>${Math.round(o.spo2)}</b>` : ""}</div>
        <div class="tlast muted">${last ? lg.length + " change" + (lg.length > 1 ? "s" : "") + " · last " + (last.at ? ago(last.at) : "") + ": " + esc(E.PARAMS[last.key] ? E.PARAMS[last.key].label : last.key) + " " + esc(fmtP(last.key, last.from)) + " → " + esc(fmtP(last.key, last.to)) : "no changes yet this stage"}${stale && t.lastSeen ? " · seen " + ago(t.lastSeen) : ""}</div>
      </div>`;
    }).join("");
    $("tiles").querySelectorAll(".tile").forEach(el => { el.onclick = () => { replayId = el.dataset.id; document.querySelector(".itabs button[data-v=debrief]").click(); }; });
  }
  function shortLabel(m) {
    return ({ exhaledVt: "Vt", deliveredVt: "Vt del", Pplat: "Pplat", PIP: "PIP", etco2: "EtCO₂", spo2: "SpO₂", autoPEEP: "auto-PEEP", drivingP: "ΔP", doubleTrig: "dbl trig",
              ineffective: "missed", assistFrac: "pt-trig", cycleDelay: "cycle", inspPawMin: "min Paw", MV: "MV", Pmean: "Pmean", map: "MAP", hr: "HR" })[m] || m;
  }

  /* ---------------- debrief ---------------- */
  function renderDebrief() {
    const list = teamList(), goals = goalsNow(), keys = visibleKeys(), st = sc.stages && sc.stages[control.stage || 0];
    $("dbStage").textContent = st ? "Stage " + ((control.stage || 0) + 1) + ": " + (st.name || "") : sc.title;
    const outRows = [["exhaledVt", "Exhaled Vt", "mL", 0], ["PIP", "PIP", "cmH₂O", 0], ["Pplat", "Plateau", "cmH₂O", 0], ["autoPEEP", "Auto-PEEP", "cmH₂O", 1], ["MV", "Minute vent.", "L/min", 1], ["etco2", "EtCO₂", "mmHg", 0], ["spo2", "SpO₂", "%", 0]]
      .filter(([k]) => list.some(t => t.out && t.out[k] != null));
    let h = "<table><tr><th></th>" + list.map(t => `<th><a href="#" data-rp="${esc(t.id)}" class="${t.id === replayId ? "on" : ""}">${esc(t.name)}</a></th>`).join("") + "</tr>";
    h += `<tr class="sec"><td colspan="${list.length + 1}">Settings</td></tr>`;
    keys.forEach(k => { h += `<tr><td>${esc(E.PARAMS[k].label)}</td>` + list.map(t => `<td>${esc(fmtP(k, t.settings && t.settings[k]))}</td>`).join("") + "</tr>"; });
    h += `<tr class="sec"><td colspan="${list.length + 1}">Targets</td></tr>`;
    goals.forEach((g, i) => { h += `<tr><td>${esc(E.goalText(g))}</td>` + list.map(t => `<td class="${ST.goalClass(t.goals && t.goals[i])}">${ST.goalText(t.goals && t.goals[i])}</td>`).join("") + "</tr>"; });
    h += `<tr class="sec"><td colspan="${list.length + 1}">Outcomes</td></tr>`;
    outRows.forEach(([k, lab, u, d]) => { h += `<tr><td>${lab} <span class="muted">${u}</span></td>` + list.map(t => `<td>${t.out && t.out[k] != null ? t.out[k].toFixed(d) : "–"}</td>`).join("") + "</tr>"; });
    h += `<tr><td>Changes this stage</td>` + list.map(t => `<td>${stageLog(t.id).length}</td>`).join("") + "</tr></table>";
    $("dbTable").innerHTML = list.length ? h : "<p class='muted'>No teams yet.</p>";
    $("dbTable").querySelectorAll("[data-rp]").forEach(a => { a.onclick = ev => { ev.preventDefault(); replayId = a.dataset.rp; startReplay(); renderDebrief(); }; });
    $("dbTimeline").innerHTML = list.map(t => {
      const lg = stageLog(t.id), t0 = control.releasedAt || (lg.length ? lg[0].at : 0);
      return `<div class="tl"><b>${esc(t.name)}</b>${lg.length ? "<ol>" + lg.map(x => `<li><span class="muted">${x.at && t0 ? "+" + Math.round((x.at - t0) / 1000) + " s" : ""}</span> ${esc(E.PARAMS[x.key] ? E.PARAMS[x.key].label : x.key)} ${esc(fmtP(x.key, x.from))} → <b>${esc(fmtP(x.key, x.to))}</b></li>`).join("") + "</ol>" : " <span class='muted'>no changes</span>"}</div>`;
    }).join("");
    if (replayId && teams[replayId]) { if (!replay || replay.id !== replayId || replay.sig !== sigOf(teams[replayId])) startReplay(); }
  }

  /* ---------------- replay a team's ventilator ---------------- */
  let replay = null;
  const sigOf = t => JSON.stringify([t.stage, t.settings]);
  function startReplay() {
    const t = teams[replayId]; if (!t || !t.settings) { $("replayPanel").style.display = "none"; return; }
    const sim = new E.Simulation().load(sc);
    if (t.stage > 0) sim.gotoStage(t.stage, { fromInitial: true, announce: false });
    Object.assign(sim.P, t.settings);
    for (let i = 0; i < 600; i++) sim.advance(0.05);          // settle (30 s) before drawing
    const mk = (id, o) => new window.VentScope($(id), o);
    replay = { id: replayId, sig: sigOf(t), sim,
      P: mk("rcP", { min: 0, max: 40, color: "#ffd24a" }), F: mk("rcF", { min: -60, max: 60, color: "#4be0c8" }), V: mk("rcV", { min: 0, max: 600, color: "#ff7ac2" }) };
    const s = sim.suggestedScales();
    replay.P.max = s.pmax; replay.P.min = sim.hasEffort ? -10 : 0; replay.F.max = s.fmax; replay.F.min = -s.fmax; replay.V.max = s.vmax;
    $("rpP").textContent = s.pmax; $("rpF").textContent = "±" + s.fmax; $("rpV").textContent = s.vmax;
    $("rpName").textContent = t.name; $("rpNote").textContent = "· recreated from the team's settings at stage " + ((t.stage || 0) + 1);
    $("replayPanel").style.display = "block";
  }
  let lastTs = 0;
  function frame(ts) {
    const dt = Math.min(0.1, lastTs ? (ts - lastTs) / 1000 : 0); lastTs = ts;
    if (replay && view === "debrief") {
      replay.sim.advance(dt, x => { replay.P.push(x.t, x.paw); replay.F.push(x.t, x.flow * 60); replay.V.push(x.t, x.V); });
      const o = replay.sim.out, f = (v, d) => v != null ? v.toFixed(d) : "–";
      $("rpRo").innerHTML = [["PIP", f(o.PIP, 0), "cmH₂O"], ["Plateau", f(o.Pplat, 0), "cmH₂O"], ["Total PEEP", f(replay.sim.P.PEEP + (o.autoPEEP || 0), 0), "cmH₂O"], ["Exhaled Vt", f(o.exhaledVt, 0), "mL"],
        ["Min. vent.", f(o.MV, 2), "L/min"], ["I : E", o.IE, ""], ["EtCO₂", f(o.etco2, 0), "mmHg"], ["SpO₂", f(o.spo2, 0), "%"]]
        .map(([k, v, u]) => `<div class="ro"><div class="k">${k}</div><div class="val">${v} <span class="u">${u}</span></div></div>`).join("");
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  ready();
})();
