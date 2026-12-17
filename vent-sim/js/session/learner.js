/* Learner side of a group session. Active only when the page is opened with ?join=<code>.

   - asks for a team name (remembered on this device, so a refresh or a locked phone rejoins the same team)
   - loads the session's scenario at the stage the instructor has released
   - follows the instructor: stage releases, freeze for debrief, reveal of all teams' results, end of session
   - reports the team's settings, outcomes and goal status every 2 s, and logs each setting change
   - saves the team's state on the device, so an outage or refresh loses nothing

   Database layout (see firebase/database.rules.json):
     sessions/<code>/meta              {scenarioId, title, instructorUid, createdAt}
     sessions/<code>/control           {stage, frozen, freezeMsg, reveal, ended}
     sessions/<code>/teams/<teamId>    {uid, name, stage, settings, out, goals, status, complete, online, lastSeen}
     sessions/<code>/log/<teamId>/<id> {at, stage, key, from, to}
*/
(function () {
  "use strict";
  const qs = new URLSearchParams(location.search);
  const code = (qs.get("join") || "").trim().toUpperCase();
  if (!code) return;
  const App = window.VentApp, E = window.VentEngine, ST = window.SessionTransport;
  const T = ST.create();
  const base = "sessions/" + code;
  const saveKey = "ventSession." + code;
  // phones keep the team in localStorage; local test mode runs every team in one browser, so each tab keeps its own
  const store = T.kind === "local" ? window.sessionStorage : window.localStorage;
  let saved = null;
  try { saved = JSON.parse(store.getItem(saveKey) || "null"); } catch (e) { saved = null; }
  let teamId = saved && saved.teamId, teamName = saved && saved.name;
  let control = null, online = true, started = false;

  /* ---------- small overlay helper ---------- */
  const ov = document.createElement("div"); ov.className = "sessov"; ov.style.display = "none"; document.body.appendChild(ov);
  const esc = t => String(t == null ? "" : t).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  function overlay(html) { ov.innerHTML = '<div class="sessbox">' + html + "</div>"; ov.style.display = "flex"; }
  function hideOverlay() { ov.style.display = "none"; }

  function persist() {
    if (!teamId || !App.sim.scenario) return;
    try {
      store.setItem(saveKey, JSON.stringify({ teamId, name: teamName, stage: App.sim.stageIdx, settings: { ...App.sim.P },
        entry: App.stageEntrySettings, scenarioId: App.sim.scenario.id }));
    } catch (e) {}
  }

  /* ---------- join ---------- */
  async function start() {
    overlay("<b>Connecting to session " + esc(code) + "…</b>");
    try { await T.init(); }
    catch (e) { overlay("<b>Could not connect</b><p>" + esc(e.message || e) + "</p><p>Check the network connection and reload the page.</p>"); return; }
    const meta = await T.get(base + "/meta").catch(() => null);
    if (!meta) { overlay("<b>Session " + esc(code) + " not found</b><p>Check the code with your instructor" + (T.kind === "local" ? " (local test mode: the instructor console must be open in this same browser)" : "") + ".</p>"); return; }
    const sc = E.scenarios[meta.scenarioId];
    if (!sc) { overlay("<b>This page does not include the scenario '" + esc(meta.scenarioId) + "'.</b><p>Ask your instructor to check the scenario files.</p>"); return; }
    if (saved && saved.scenarioId && saved.scenarioId !== meta.scenarioId) saved = null;
    if (teamId && teamName) return joined(meta);
    const quick = [1, 2, 3, 4, 5, 6].map(n => `<button class="btn" data-n="Team ${n}">Team ${n}</button>`).join("");
    overlay(`<div class="sesshead">Session <b>${esc(code)}</b></div><h2>${esc(meta.title || sc.title)}</h2>
      <p>Choose your team. Your team's settings stay private until the debrief.</p>
      <div class="quickteams">${quick}</div>
      <div class="row" style="margin-top:12px"><input id="teamName" maxlength="24" placeholder="or type a team name"><button class="btn primary" id="joinBtn" style="width:auto">Join</button></div>`);
    const go = name => { name = (name || "").trim(); if (!name) return; teamName = name; teamId = ST.newId(); joined(meta); };
    ov.querySelectorAll("[data-n]").forEach(b => { b.onclick = () => go(b.dataset.n); });
    ov.querySelector("#joinBtn").onclick = () => go(ov.querySelector("#teamName").value);
    ov.querySelector("#teamName").onkeydown = e => { if (e.key === "Enter") go(e.target.value); };
  }

  async function joined(meta) {
    hideOverlay();
    const tpath = base + "/teams/" + teamId;
    await T.update(tpath, { uid: T.uid, name: teamName, joinedAt: T.timestamp(), online: true });
    T.onDisconnectUpdate(tpath, { online: false, lastSeen: T.timestamp() });
    T.onConnection(c => {
      online = c; App.setSession({ code, team: teamName, online: c });
      if (c && started) { T.update(tpath, { online: true }); T.onDisconnectUpdate(tpath, { online: false, lastSeen: T.timestamp() }); }
    });
    App.setSession({ code, team: teamName, online: true });
    App.onChange(ch => {
      T.push(base + "/log/" + teamId, { at: T.timestamp(), stage: ch.stage, key: ch.key, from: ch.from, to: ch.to }).catch(() => {});
      persist();
    });
    T.on(base + "/control", c => applyControl(meta, c || { stage: 0 }));
    setInterval(publish, 2000);
    window.addEventListener("pagehide", persist);
  }

  /* ---------- follow the instructor ---------- */
  function applyControl(meta, c) {
    const prev = control; control = c;
    const target = Math.max(0, c.stage || 0);
    if (!started) {
      started = true;
      if (saved && saved.stage != null && saved.stage <= target && saved.settings) {
        App.loadSession(meta.scenarioId, { stage: saved.stage, settings: saved.settings, entrySettings: saved.entry });
      } else App.loadSession(meta.scenarioId, { stage: target });
    }
    const sim = App.sim;
    if (target > sim.stageIdx) { while (sim.stageIdx < target) App.gotoStage(sim.stageIdx + 1); }   // step, so each stage's "as found" settings apply in order
    else if (target < sim.stageIdx) App.gotoStage(target);
    persist();
    if (c.ended) { App.setFrozen(true, "Session ended", "Thank you — the instructor has closed this session."); hideOverlay(); return; }
    if (c.reveal) { showResults(meta); return; }
    if (prev && prev.reveal && !c.reveal) hideOverlay();
    App.setFrozen(!!c.frozen, "Debrief", c.freezeMsg || "Eyes on the main screen.");
  }

  /* ---------- debrief: all teams side by side (only readable once the instructor reveals them) ---------- */
  let unsubTeams = null;
  function showResults(meta) {
    App.setFrozen(false);
    if (unsubTeams) unsubTeams();
    unsubTeams = T.on(base + "/teams", teams => {
      if (!control || !control.reveal) { if (unsubTeams) { unsubTeams(); unsubTeams = null; } return; }
      const list = Object.entries(teams || {}).map(([id, t]) => ({ id, ...t })).sort((a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true }));
      const sc = E.scenarios[meta.scenarioId], st = sc.stages && sc.stages[control.stage];
      const keys = E.modes[sc.mode || "VC"].paramKeys.filter(k => { const cfg = App.sim.controls[k]; return cfg && cfg.state !== "hidden"; });
      const goals = App.sim.goals;
      let h = `<div class="sesshead">Debrief · ${st ? "Stage " + (control.stage + 1) + ": " + esc(st.name || "") : esc(sc.title)}</div><div class="restable"><table><tr><th></th>` +
        list.map(t => `<th class="${t.id === teamId ? "me" : ""}">${esc(t.name)}</th>`).join("") + "</tr>";
      keys.forEach(k => { const d = E.PARAMS[k]; h += `<tr><td>${esc(d.label)}</td>` + list.map(t => `<td>${t.settings && t.settings[k] != null ? esc(d.fmt ? d.fmt(t.settings[k]) : t.settings[k]) : "–"}</td>`).join("") + "</tr>"; });
      goals.forEach((g, i) => { h += `<tr class="g"><td>${esc(E.goalText(g))}</td>` + list.map(t => `<td class="${ST.goalClass(t.goals && t.goals[i])}">${ST.goalText(t.goals && t.goals[i])}</td>`).join("") + "</tr>"; });
      h += "</table></div><p class='muted'>Your team is highlighted.</p>";
      overlay(h);
    });
  }

  /* ---------- report status ---------- */
  function publish() {
    const sim = App.sim; if (!sim.scenario || !teamId) return;
    const keys = E.modes[sim.scenario.mode || "VC"].paramKeys, settings = {};
    keys.forEach(k => { settings[k] = sim.P[k]; });
    const g = sim.grade || { results: [], status: "" };
    T.update(base + "/teams/" + teamId, {
      uid: T.uid, name: teamName, stage: sim.stageIdx, settings, out: ST.packOut(sim.out),
      goals: g.results.map(r => ({ pass: !!r.pass, stable: !!g.stable, value: typeof r.value === "number" ? Math.round(r.value * 100) / 100 : null })),
      status: g.status || "", complete: !!sim.completeFired, online: true, lastSeen: T.timestamp()
    }).catch(() => {});
    persist();
  }

  start();
})();
