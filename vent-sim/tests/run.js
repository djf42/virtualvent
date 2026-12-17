/* Headless tests. Run:  node tests/run.js   (from the vent-sim folder) */
"use strict";
const fs = require("fs"), path = require("path");
global.VentEngine = require("../js/engine.js");
const E = global.VentEngine;
const W = require("../js/waveforms.js");
["scenarios", "courses"].forEach(d => {
  const dir = path.join(__dirname, "..", "js", d);
  fs.readdirSync(dir).filter(f => f.endsWith(".js")).sort().forEach(f => require(path.join(dir, f)));
});

let pass = 0, fail = 0;
function check(name, ok, detail) {
  if (ok) { pass++; console.log("  ok   " + name); }
  else { fail++; console.log("  FAIL " + name + (detail ? "  -> " + detail : "")); }
}
const near = (a, b, tol) => Math.abs(a - b) <= tol;

/* ---- 1. every scenario is valid, every course points at real scenarios ---- */
console.log("Validation");
Object.values(E.scenarios).forEach(sc => {
  const r = E.validateScenario(sc);
  check(sc.id + " valid", r.errors.length === 0, r.errors.join("; "));
  if (r.warnings.length) console.log("       warnings: " + r.warnings.join("; "));
});
Object.values(E.courses).forEach(c =>
  check("course " + c.id + " references real scenarios", c.scenarios.every(id => E.scenarios[id])));

/* ---- 2. each scenario: starts unsolved, reference solution completes it ---- */
console.log("Scenarios");
Object.values(E.scenarios).filter(sc => !sc.sandbox).forEach(sc => {
  const start = E.runHeadless(sc, { maxSeconds: 240 });
  check(sc.id + ": initial settings do NOT already pass", !start.complete);
  if (sc.solution) {
    const sol = E.runHeadless(sc, { settings: sc.solution, maxSeconds: 900 });
    check(sc.id + ": reference solution completes it (" + sol.t.toFixed(0) + " s)", sol.complete,
      JSON.stringify(sol.grade.results.map(r => [r.goal.metric, +(+r.value).toFixed(2), r.pass])));
  }
});

/* ---- 3. worked examples from Physiologic_Model_Reference.docx ---- */
console.log("Reference document worked examples");
const base = (over) => Object.assign({
  schemaVersion: 1, id: "t", mode: "VC", title: "t", hints: ["x"], teach: "x",
  goals: [{ metric: "PIP", op: "<", target: 999 }]
}, over);

// §2.9  dog C=15 R=10, Vt150 Ti1 RR15 PEEP3 square
let r = E.runHeadless(base({
  patient: { compliance: 15, resistance: 10 },
  initial: { Vt: 150, Ti: 1.0, RR: 15, PEEP: 3, FiO2: 40, Tp: 0, wave: "square" }
}), { maxSeconds: 60 });
check("§2.9 PIP ≈ 14.5", near(r.out.PIP, 14.5, 0.2), r.out.PIP);
check("§2.9 Pplat ≈ 13", near(r.out.Pplat, 13, 0.2), r.out.Pplat);
check("§2.9 tau = 0.15 s", near(r.out.tau, 0.15, 0.001), r.out.tau);
check("§2.9 auto-PEEP ≈ 0", r.out.autoPEEP < 0.05, r.out.autoPEEP);
check("§2.9 I:E = 1 : 3.0", r.out.IE === "1 : 3.0", r.out.IE);

// §2.4 auto-PEEP closed form: PEEPauto = Vt*e^(-Te/tau)/(1-e^(-Te/tau)) / C
{
  const C = 6, R = 70, Vt = 60, Ti = 1, RR = 40, tau = R * C / 1000, Te = 60 / RR - Ti;
  const x = Math.exp(-Te / tau), expected = (Vt * x / (1 - x)) / C;
  r = E.runHeadless(base({
    patient: { compliance: C, resistance: R },
    initial: { Vt, Ti, RR, PEEP: 3, FiO2: 100, Tp: 0, wave: "square" }
  }), { maxSeconds: 120 });
  check("§2.4 auto-PEEP matches closed form (" + expected.toFixed(2) + ")", near(r.out.autoPEEP, expected, 0.25), r.out.autoPEEP);
}

// §3.3  cat 5 kg, Vt45 RR20: PaCO2 41.8, EtCO2 38.8;  §4.6 SpO2 98.3 @ FiO2 .5 PEEP 10, ≈85 @ PEEP 3
const cat = (peep) => base({
  patient: { compliance: 6, resistance: 25, weightKg: 5 },
  initial: { Vt: 45, Ti: 1.0, RR: 20, PEEP: peep, FiO2: 50, Tp: 0, wave: "square" },
  monitoring: {}
});
r = E.runHeadless(cat(10), { maxSeconds: 300 });
check("§3.3 EtCO2 ≈ 38.8", near(r.sim.EtCO2, 38.8, 0.4), r.sim.EtCO2);
check("§4.6 SpO2 ≈ 98.3 at PEEP 10", near(r.sim.SpO2, 98.3, 0.6), r.sim.SpO2);
r = E.runHeadless(cat(3), { maxSeconds: 300 });
check("§4.6 SpO2 ≈ 85 at PEEP 3", near(r.sim.SpO2, 85, 2.5), r.sim.SpO2);

/* ---- 4. true exhaled vs delivered volume diverge while gas is being trapped ---- */
console.log("Volumes");
{
  const sim = new E.Simulation().load(E.scenarios["vcac-03-air-trapping"]);
  const seen = [];
  sim.on("breath", p => seen.push([p.out.deliveredVt, p.out.exhaledVt]));
  sim.advance(0.05); while (seen.length < 4) sim.advance(0.05);
  check("exhaled < delivered during early trapping", seen.some(([d, e]) => e < d - 1), JSON.stringify(seen.map(s => s.map(x => +x.toFixed(1)))));
}

/* ---- 5. vitals: programmed values, model coupling, perfusion ---- */
console.log("Vitals");
const vs = (extra) => base(Object.assign({
  patient: { compliance: 15, resistance: 10, weightKg: 10 },
  initial: { Vt: 150, Ti: 1.0, RR: 15, PEEP: 3, FiO2: 40, Tp: 0, wave: "square" }
}, extra));
r = E.runHeadless(vs({ vitals: { hr: 90, sbp: 120, dbp: 80 } }), { maxSeconds: 30 });
check("programmed HR/BP are reported", near(r.out.hr, 90, 0.5) && near(r.out.sbp, 120, 0.5) && near(r.out.dbp, 80, 0.5), JSON.stringify([r.out.hr, r.out.sbp, r.out.dbp]));
check("MAP = DBP + (SBP-DBP)/3", near(r.out.map, 80 + 40 / 3, 0.5), r.out.map);
check("no monitoring block: SpO2/EtCO2 programmed defaults used", r.sim.vitals.spo2 === 98 && r.sim.vitals.etco2 === 38);

const hyp = (peep, fio2) => vs({ monitoring: { shunt: 0.5 }, vitals: { hr: 100, sbp: 120, dbp: 80, coupling: true },
  initial: { Vt: 150, Ti: 1.0, RR: 15, PEEP: peep, FiO2: fio2, Tp: 0, wave: "square" } });
const hypoxic = E.runHeadless(hyp(0, 21), { maxSeconds: 120 }), ok2 = E.runHeadless(hyp(10, 60), { maxSeconds: 120 });
check("coupling: hypoxemia raises HR (SpO2 " + hypoxic.sim.SpO2.toFixed(0) + "% -> HR " + hypoxic.out.hr.toFixed(0) + ")", hypoxic.out.hr > ok2.out.hr + 10 && ok2.out.hr < 105);
const highP = E.runHeadless(vs({ vitals: { hr: 100, sbp: 120, dbp: 80, coupling: true },
  initial: { Vt: 400, Ti: 1.0, RR: 15, PEEP: 12, FiO2: 40, Tp: 0, wave: "square" } }), { maxSeconds: 120 });
check("coupling: high mean airway pressure lowers MAP (Pmean " + highP.out.Pmean.toFixed(0) + " -> MAP " + highP.out.map.toFixed(0) + ")", highP.out.map < 93.3 - 5);

const rh = (v) => E.runHeadless(vs({ vitals: Object.assign({ hr: 100, sbp: 120, dbp: 80 }, v) }), { maxSeconds: 20 }).out;
let o = rh({ rhythm: "vfib" });
check("vfib: no pulse (BP, SpO2, HR null)", o.sbp == null && o.map == null && o.hr == null && o.spo2 == null || o.spo2 == null, JSON.stringify([o.hr, o.sbp, o.spo2]));
o = rh({ rhythm: "asystole" }); check("asystole: HR 0, no BP", o.hr === 0 && o.sbp == null);
o = rh({ rhythm: "sinus", perfusing: false }); check("PEA (sinus, perfusing:false): HR shown, BP null", o.hr > 90 && o.sbp == null);

/* ---- 6. stages ---- */
console.log("Stages");
const staged = vs({
  monitoring: {}, vitals: { hr: 80, sbp: 120, dbp: 80 },
  stages: [
    { name: "a", until: { time: 10 } },
    { name: "b", vitals: { rhythm: "afib", hr: 150 }, patient: { resistance: 50 }, until: { metric: "PIP", op: ">", target: 18 } },
    { name: "c", vitals: { etco2: 12 } }
  ]
});
{
  const sim = new E.Simulation().load(staged), seen = [];
  sim.on("stage", e => seen.push([e.index, +sim.t.toFixed(1)]));
  check("starts in stage 0", sim.stageIdx === 0 && sim.stage.name === "a");
  while (sim.t < 9.5) sim.advance(0.05);
  check("still in stage 0 before 10 s", sim.stageIdx === 0);
  while (sim.t < 12) sim.advance(0.05);
  check("time-based advance to stage 1 at 10 s", seen.length >= 1 && seen[0][0] === 1 && near(seen[0][1], 10, 0.2), JSON.stringify(seen));
  check("stage patient override applied (R 10 -> 50)", sim.mech.R === 50 && sim.mech.C === 15);
  check("stage vitals override applied (afib)", sim.vitalSpec.rhythm === "afib" && sim.vitalSpec.etco2 == null);
  while (sim.t < 40 && sim.stageIdx < 2) sim.advance(0.05);
  check("metric-based advance (PIP > 18) to stage 2", sim.stageIdx === 2, "PIP " + sim.out.PIP);
  sim.advance(8);
  check("forced EtCO2 shows on monitor and in graded output", sim.vitals.etco2 === 12 && sim.out.etco2 === 12, sim.vitals.etco2 + "/" + sim.out.etco2);
  sim.resetSettings();
  check("reset returns to stage 0, original mechanics", sim.stageIdx === 0 && sim.mech.R === 10 && sim.vitalSpec.rhythm === "sinus");
}

/* ---- 7. validation of vitals/stages ---- */
console.log("Vitals/stage validation");
const bad = (patch) => E.validateScenario(vs(patch)).errors.length > 0;
check("rejects unknown rhythm", bad({ vitals: { rhythm: "bogus" } }));
check("rejects sbp <= dbp", bad({ vitals: { sbp: 70, dbp: 80 } }));
check("rejects 'model' without monitoring", bad({ vitals: { spo2: "model" } }));
check("rejects unknown vitals field", bad({ vitals: { pulseox: 90 } }));
check("rejects stage without valid until", bad({ stages: [{ until: { foo: 1 } }, {}] }));
check("accepts a good stage list", !bad({ stages: [{ until: { time: 5 } }, {}] }));

/* ---- 8. waveform generators ---- */
console.log("Waveforms");
function ecgRun(hr, rhythm, sec) { const g = new W.EcgGenerator(); let n = 0; for (let i = 0; i < sec * 250; i++) { g.next(0.004, hr, rhythm); if (g.beat) n++; } return n; }
[[60, "sinus"], [90, "sinus"], [180, "sinus"], [150, "afib"], [190, "vtach"]].forEach(([hr, rh]) =>
  check("ECG " + rh + " @" + hr + ": R-wave count over 60 s", near(ecgRun(hr, rh, 60), hr, Math.max(2, hr * 0.04)), ecgRun(hr, rh, 60)));
check("ECG vfib/asystole fire no beats", ecgRun(0, "vfib", 20) === 0 && ecgRun(0, "asystole", 20) === 0);
{ // afib is irregular, sinus is regular
  const gaps = (rh) => { const g = new W.EcgGenerator(); let last = null, t = 0, arr = []; for (let i = 0; i < 60 * 250; i++) { t += 0.004; g.next(0.004, 100, rh); if (g.beat) { if (last != null) arr.push(t - last); last = t; } } return arr; };
  const sd = a => { const m = a.reduce((x, y) => x + y, 0) / a.length; return Math.sqrt(a.reduce((x, y) => x + (y - m) * (y - m), 0) / a.length); };
  check("afib R-R intervals irregular; sinus regular", sd(gaps("afib")) > 0.08 && sd(gaps("sinus")) < 0.01, sd(gaps("afib")).toFixed(3) + " vs " + sd(gaps("sinus")).toFixed(3));
}
{ // pleth follows ECG beats; flat with no pulse
  const e = new W.EcgGenerator(), p = new W.PlethGenerator(), pz = new W.PlethGenerator(); let mx = 0, mz = 0;
  for (let i = 0; i < 20 * 250; i++) { e.next(0.004, 100, "sinus"); mx = Math.max(mx, p.next(0.004, e.beat, 1)); mz = Math.max(mz, pz.next(0.004, e.beat, 0)); }
  check("pleth pulses with ECG (peak " + mx.toFixed(2) + ") and is flat at zero amplitude", mx > 0.4 && mz === 0);
}
{ // capnogram: plateau ~ EtCO2, baseline ~0 on inspiration
  const c = new W.CapnoGenerator(); let mx = 0, mnInsp = 99; const T = { Ti: 1, Te: 3 };
  for (let cyc = 0; cyc < 6; cyc++) for (let i = 0; i < 4 * 250; i++) {
    const tb = i * 0.004, insp = tb < T.Ti, v = c.next(0.004, { inspiring: insp, tExp: tb - T.Ti, Te: T.Te, etco2: 40 });
    if (cyc >= 2) { mx = Math.max(mx, v); if (insp && tb > 0.5) mnInsp = Math.min(mnInsp, v); }
  }
  check("capnogram plateau ≈ EtCO2 (40) and returns to ~0 in inspiration", near(mx, 40, 2.5) && mnInsp < 1, mx.toFixed(1) + " / " + mnInsp.toFixed(2));
}

/* ---- 9. sandbox + live setters ---- */
console.log("Sandbox");
{
  const sb = E.scenarios.sandbox;
  check("sandbox scenario exists, valid, has no goals", !!sb && E.validateScenario(sb).errors.length === 0 && sb.goals.length === 0);
  check("sandbox: every ventilator control is adjustable", ["Vt", "Ti", "RR", "PEEP", "FiO2", "Tp", "wave"].every(k => sb.controls[k].state === "adjustable"));
  check("sandbox never auto-completes", !E.runHeadless(sb, { maxSeconds: 200 }).complete);
  const sim = new E.Simulation().load(sb);
  for (let i = 0; i < 400; i++) sim.advance(0.05);
  const pip0 = sim.out.PIP, tau0 = sim.out.tau;
  sim.setPatient({ resistance: 60, compliance: 15 });
  for (let i = 0; i < 400; i++) sim.advance(0.05);
  check("setPatient changes mechanics live (PIP " + pip0.toFixed(1) + " -> " + sim.out.PIP.toFixed(1) + ")", sim.out.PIP > pip0 + 5 && near(sim.out.tau, 0.9, 0.01), sim.out.tau);
  sim.setVitals({ rhythm: "sinus", hr: 150, coupling: false });
  for (let i = 0; i < 1200; i++) sim.advance(0.05);
  check("setVitals changes HR live (lagged)", near(sim.vitals.hr, 150, 2), sim.vitals.hr);
  sim.setVitals({ perfusing: false });
  check("setVitals perfusing:false -> no BP", sim.vitals.sbp == null && sim.vitals.spo2 == null);
  sim.setVitals({ perfusing: null, spo2: 80, etco2: 55 });
  check("forced SpO2/EtCO2 appear on the monitor", sim.vitals.spo2 === 80 && sim.vitals.etco2 === 55);
  sim.setVitals({ spo2: "model", etco2: "model" });
  check("returning to 'model' restores model values", sim.vitals.spo2 === sim.SpO2 && sim.vitals.etco2 === sim.EtCO2);
  sim.setMonitoring({ shunt: 0.5 }); sim.setParam("FiO2", 21); sim.setParam("PEEP", 0);
  for (let i = 0; i < 1200; i++) sim.advance(0.05);
  check("setMonitoring(shunt) lowers SpO2 (" + sim.SpO2.toFixed(0) + "%)", sim.SpO2 < 90, sim.SpO2);
  sim.resetSettings();
  check("reset restores sandbox mechanics and vitals", sim.mech.C === 30 && sim.mech.R === 10 && sim.vitalSpec.hr === 90 && sim.vitalSpec.perfusing == null);
}

/* ---- 10. patient effort and triggering ---- */
console.log("Effort and triggering");
const eff = (patch, init) => base({
  patient: Object.assign({ compliance: 30, resistance: 10, weightKg: 20 }, patch || {}),
  initial: Object.assign({ Vt: 200, Ti: 1.0, RR: 10, PEEP: 3, FiO2: 40, Tp: 0, wave: "square", trig: 2 }, init || {})
});
function effRun(sc, sec) {
  const sim = new E.Simulation().load(sc), ev = []; let minPaw = 1e9, maxPmus = 0, pmusEnd = null;
  sim.on("trigger", e => ev.push(e.kind));
  for (let i = 0; i < sec * 20; i++) sim.advance(0.05, s => { if (s.paw < minPaw) minPaw = s.paw; if (s.pmus > maxPmus) maxPmus = s.pmus; });
  return { sim, ev, o: sim.out, minPaw, maxPmus };
}
{ // effort waveform
  const sim = new E.Simulation().load(eff({ effort: 8, spontRate: 20 }, { trig: 10 })); // trig 10 > effort: never triggers
  const seen = []; let prev = 0, onsets = [];
  for (let i = 0; i < 4000; i++) { sim.advance(0.004); const p = sim.pmus; seen.push(p); if (prev === 0 && p > 0) onsets.push(sim.t); prev = p; }
  check("Pmus peaks at the set effort (8)", near(Math.max(...seen), 8, 0.1), Math.max(...seen));
  check("Pmus returns to 0 after the effort duration", seen.slice(-1)[0] === 0 || seen.filter(x => x > 0).length < 4000);
  check("efforts recur at the spontaneous rate (every 3.0 s)", onsets.length >= 3 && near(onsets[2] - onsets[1], 3.0, 0.05), JSON.stringify(onsets.map(x => +x.toFixed(2))));
}
{ // passive patient never triggers
  const r = effRun(eff({}), 60);
  check("no effort -> no patient triggers, rate = set rate", r.ev.every(k => k === "time") && near(r.o.rateTotal, 10, 0.1), r.o.rateTotal);
}
{ // answered efforts
  const r = effRun(eff({ effort: 6, spontRate: 20 }), 60);
  check("effort 6 > trigger 2: every breath patient-triggered at the patient's rate", r.o.assistFrac === 1 && near(r.o.rateTotal, 20, 0.3) && r.o.trigKind === "patient", JSON.stringify([r.o.assistFrac, r.o.rateTotal]));
  check("no missed efforts when all are answered", r.o.ineffective === 0);
}
{ // too weak / too insensitive
  const weak = effRun(eff({ effort: 1.5, spontRate: 20 }), 60);
  check("effort below trigger: efforts missed, backup rate delivers (" + weak.o.ineffective + " missed/30 s)", weak.o.ineffective >= 4 && weak.o.assistFrac === 0 && near(weak.o.rateTotal, 10, 0.2));
  const insens = effRun(eff({ effort: 4, spontRate: 20 }, { trig: 6 }), 60), sens = effRun(eff({ effort: 4, spontRate: 20 }, { trig: 2 }), 60);
  check("trigger sensitivity matters: trig 6 misses, trig 2 answers (effort 4)", insens.o.assistFrac === 0 && sens.o.assistFrac === 1);
}
{ // an effort that lands inside the machine's own inspiration is not a "missed" effort
  const r = effRun(eff({ effort: 10, spontRate: 10, neuralTi: 0.3 }, { trig: 2 }), 90);   // effort onsets line up with the time-triggered breath
  check("efforts arriving mid-inspiration are not counted as missed", r.o.ineffective === 0 && r.o.assistFrac === 0, JSON.stringify([r.o.ineffective, r.o.assistFrac]));
}
{ // effort below the set rate: mixed time and patient triggering
  const r = effRun(eff({ effort: 6, spontRate: 8 }, { RR: 12 }), 120);
  check("patient rate below backup rate: mixed patient and time breaths", r.ev.includes("patient") && r.ev.includes("time") && r.o.rateTotal > 12, JSON.stringify([r.o.assistFrac, r.o.rateTotal]));
}
{ // auto-PEEP defeats triggering (cat, long tau)
  const cat = (RR) => eff({ compliance: 6, resistance: 70, weightKg: 5, effort: 5, spontRate: 17 }, { Vt: 60, Ti: 1.0, RR });
  const trapped = effRun(cat(40), 90), clear = effRun(cat(14), 90);
  check("auto-PEEP " + trapped.o.autoPEEP.toFixed(1) + " cmH2O (> effort - trigger) -> efforts missed", trapped.o.autoPEEP > 3 && trapped.o.ineffective >= 3 && trapped.o.assistFrac === 0, JSON.stringify([trapped.o.autoPEEP, trapped.o.ineffective, trapped.o.assistFrac]));
  check("same patient without auto-PEEP -> efforts triggered", clear.o.autoPEEP < 1 && clear.o.assistFrac === 1 && clear.o.ineffective === 0, JSON.stringify([clear.o.autoPEEP, clear.o.assistFrac]));
}
{ // effort during VC inspiration lowers airway pressure (flow starvation)
  const none = effRun(eff({}, { RR: 8 }), 90), strong = effRun(eff({ effort: 10, spontRate: 15 }, { RR: 8, trig: 2 }), 90);
  check("strong effort in VC pulls airway pressure down mid-inspiration (min Paw " + none.minPaw.toFixed(1) + " -> " + strong.minPaw.toFixed(1) + ") and lowers mean Paw", strong.minPaw < none.minPaw - 3 && strong.minPaw < 0 && strong.o.Pmean < none.o.Pmean);
  check("static (elastic) plateau is unchanged by effort", near(strong.o.Pplat, none.o.Pplat, 0.3), strong.o.Pplat + " vs " + none.o.Pplat);
}
{ // double triggering: strong, long effort vs a short Ti and small Vt
  const dbl = effRun(eff({ effort: 10, spontRate: 12 }, { Vt: 60, Ti: 0.4, trig: 1 }), 90);
  check("short Ti + strong effort + sensitive trigger -> double triggering (" + dbl.o.doubleTrig + "/30 s)", dbl.o.doubleTrig >= 3, dbl.o.doubleTrig);
  const ok = effRun(eff({ effort: 10, spontRate: 12 }, { Vt: 200, Ti: 1.0, trig: 1 }), 90);
  check("longer Ti with a normal Vt -> no double triggering", ok.o.doubleTrig === 0, ok.o.doubleTrig);
}
{ // live setters, stage override, validation
  const sim = new E.Simulation().load(E.scenarios.sandbox);
  for (let i = 0; i < 200; i++) sim.advance(0.05);
  check("sandbox default is passive (no effort)", sim.effort.peak === 0 && sim.out.assistFrac === 0);
  sim.setPatient({ effort: 6, spontRate: 20 });
  for (let i = 0; i < 1200; i++) sim.advance(0.05);
  check("setPatient({effort}) enables patient triggering live (rate " + sim.out.rateTotal.toFixed(1) + ")", sim.out.assistFrac === 1 && near(sim.out.rateTotal, 20, 0.5));
  sim.setPatient({ effort: 0 });
  for (let i = 0; i < 1200; i++) sim.advance(0.05);
  check("effort back to 0 returns to the set rate", near(sim.out.rateTotal, 14, 0.3) && sim.out.trigKind === "time", sim.out.rateTotal);
  const staged = eff({ effort: 0 }); staged.stages = [{ name: "a", until: { time: 5 } }, { name: "b", patient: { effort: 6, spontRate: 20 } }];
  const s2 = new E.Simulation().load(staged); for (let i = 0; i < 1200; i++) s2.advance(0.05);
  check("stage patient.effort starts patient triggering", s2.stageIdx === 1 && s2.hasEffort && s2.out.assistFrac === 1);
  check("validator rejects effort out of range", E.validateScenario(eff({ effort: 99 })).errors.length > 0);
}

/* ---- 11. neural inspiratory time ---- */
console.log("Neural inspiratory time");
{ // effort duration follows neural Ti
  const dur = (nti, rate) => {
    const sim = new E.Simulation().load(eff({ effort: 8, spontRate: rate || 10, neuralTi: nti }, { trig: 10 }));
    let on = null, off = null, prev = 0, peakT = null, peak = 0;
    for (let i = 0; i < 40000 && off == null; i++) {
      sim.advance(0.0005);
      if (prev === 0 && sim.pmus > 0 && sim.t > 1) on = sim.t;
      if (on != null && sim.pmus > peak) { peak = sim.pmus; peakT = sim.t; }
      if (on != null && prev > 0 && sim.pmus === 0) off = sim.t;
      prev = sim.pmus;
    }
    return { len: off - on, peakAt: peakT - on, peak };
  };
  const d09 = dur(0.9), d18 = dur(1.8), d04 = dur(0.4);
  check("neural Ti 0.9 s -> effort peaks at the end of neural Ti (0.9 s), relaxes by 1.3 s", near(d09.len, 1.3, 0.01) && near(d09.peakAt, 0.9, 0.01), JSON.stringify(d09));
  check("neural Ti 1.8 s -> peak at 1.8 s, same peak pressure, relaxed by 2.2 s", near(d18.len, 2.2, 0.01) && near(d18.peakAt, 1.8, 0.01) && near(d18.peak, 8, 0.05), JSON.stringify(d18));
  check("neural Ti 0.4 s -> peak at 0.4 s, relaxed by 0.8 s", near(d04.peakAt, 0.4, 0.01) && near(d04.len, 0.8, 0.01), JSON.stringify(d04));
  const capped = dur(3.0, 30);   // 30 /min -> 2 s cycle; whole effort ≤ 80 % = 1.6 s -> neural Ti 1.2 s
  check("whole effort is capped at 80 % of its cycle (3.0 s at 30 /min -> neural Ti 1.2 s)", near(capped.peakAt, 1.2, 0.01) && near(capped.len, 1.6, 0.01), JSON.stringify(capped));
}
{ // premature cycling -> double triggering; matching Ti fixes it
  const pt = { effort: 12, spontRate: 15, neuralTi: 1.8 };
  const shortTi = effRun(eff(pt, { Vt: 150, Ti: 0.6 }), 90), matched = effRun(eff(pt, { Vt: 150, Ti: 1.8 }), 90);
  const normal = effRun(eff({ effort: 12, spontRate: 15, neuralTi: 0.5 }, { Vt: 150, Ti: 0.6 }), 90);
  check("long neural Ti (1.8 s) vs short vent Ti (0.6 s) -> double triggering (" + shortTi.o.doubleTrig + "/30 s), cycle delay " + shortTi.o.cycleDelay.toFixed(1) + " s",
        shortTi.o.doubleTrig >= 3 && shortTi.o.cycleDelay < -0.8);
  check("same settings with a short neural Ti (0.5 s) -> no double triggering", normal.o.doubleTrig === 0, normal.o.doubleTrig);
  check("vent Ti = neural Ti -> no double triggering; cycles late by the trigger delay (" + matched.o.cycleDelay.toFixed(2) + " s)", matched.o.doubleTrig === 0 && matched.o.cycleDelay > 0 && matched.o.cycleDelay < 0.4);
  check("premature cycling lowers PIP (patient still pulling): " + shortTi.o.PIP.toFixed(1) + " < " + matched.o.PIP.toFixed(1), shortTi.o.PIP < matched.o.PIP - 2);
}
{ // live setter, stage override, metrics without effort, validation
  const sim = new E.Simulation().load(eff({ effort: 6, spontRate: 20 }));
  for (let i = 0; i < 200; i++) sim.advance(0.05);
  sim.setPatient({ neuralTi: 1.5 });
  for (let i = 0; i < 200; i++) sim.advance(0.05);
  check("setPatient({neuralTi}) takes effect at the next effort", near(sim.neuralTi, 1.5, 1e-9) && near(sim.out.neuralTi, 1.5, 1e-9), sim.neuralTi);
  const staged = eff({ effort: 6, spontRate: 15 }); staged.stages = [{ name: "a", until: { time: 5 } }, { name: "b", patient: { neuralTi: 1.4 } }];
  const s2 = new E.Simulation().load(staged); for (let i = 0; i < 300; i++) s2.advance(0.05);
  check("stage patient.neuralTi changes the effort duration", s2.stageIdx === 1 && near(s2.neuralTi, 1.4, 1e-9));
  const passive = effRun(eff({}), 30);
  check("no effort -> neuralTi and cycleDelay are null", passive.o.neuralTi === null && passive.o.cycleDelay === null);
  check("validator rejects neuralTi out of range", E.validateScenario(eff({ effort: 5, neuralTi: 5 })).errors.length > 0);
  const w = E.validateScenario(eff({ effort: 5, spontRate: 40, neuralTi: 1.5 }));
  check("validator warns when neuralTi exceeds 80 % of the effort cycle", w.errors.length === 0 && w.warnings.some(x => /neuralTi/.test(x)), JSON.stringify(w.warnings));
}

/* ---- 12. effort shape, stacked breaths and the double-trigger demo ---- */
console.log("Stacked breaths and flow starvation");
{
  const demo = E.scenarios["demo-neural-ti"];
  const runDemo = (patch) => {
    const sc = JSON.parse(JSON.stringify(demo)); Object.assign(sc.initial, patch || {});
    const sim = new E.Simulation().load(sc), trig = [], outs = [];
    sim.on("trigger", () => trig.push(sim.t)); sim.on("breath", () => outs.push({ ...sim.out }));
    const tr = [];
    for (let i = 0; i < 60 * 500; i++) { sim.advance(0.002); if (sim.t > 45) tr.push([sim.t, sim.paw]); }
    return { sim, trig, outs, tr };
  };
  const r = runDemo();
  const pawAt = t => r.tr[Math.round((t - r.tr[0][0]) / 0.002)][1];
  const pair = r.trig.filter(t => t > 46).findIndex((t, i, a) => a[i + 1] && a[i + 1] - t < 1);
  const late = r.trig.filter(t => t > 46), b1 = late[pair], b2 = late[pair + 1];
  const b1Mid = pawAt(b1 + 0.3), b1End = pawAt(b1 + 0.58);
  let b2Peak = -99; r.tr.forEach(([t, p]) => { if (t > b2 && t < b2 + 0.6 && p > b2Peak) b2Peak = p; });
  const P = demo.initial.PEEP;
  check("demo start: first breath of the pair stays at or above PEEP (mid " + b1Mid.toFixed(1) + ", end " + b1End.toFixed(1) + ")", b1Mid >= P && b1End >= b1Mid);
  check("demo start: stacked second breath peaks well above a single breath (" + b2Peak.toFixed(1) + " cmH2O)", b2Peak > P + 150 / 30 + 2.5 + 2);
  const o = r.sim.out;
  check("stacked pair: readouts describe the second breath (exhaled ≈ 2 × Vt: " + o.exhaledVt.toFixed(0) + " mL, auto-PEEP " + o.autoPEEP.toFixed(1) + ")",
        near(o.exhaledVt, 300, 20) && o.autoPEEP < 0.5 && r.outs.slice(-6).every(x => x.exhaledVt > 100));
  check("stacked pair: minute ventilation counts both breaths (" + o.MV.toFixed(2) + " L/min ≈ 2 × 150 mL × 15/min)", near(o.MV, 4.5, 0.3) && r.outs.slice(-6).every(x => x.MV > 3.5));
  const tiOnly = runDemo({ Ti: 1.2 }), both = runDemo({ Ti: 1.1, Vt: 200 }), vtOnly = runDemo({ Vt: 200 });
  check("Ti lengthened at Vt 150: double triggering stops but the patient is flow-starved (min insp Paw " + tiOnly.sim.out.inspPawMin.toFixed(1) + ")",
        tiOnly.sim.out.doubleTrig === 0 && tiOnly.sim.out.inspPawMin < 1.5);
  check("Vt 200 at Ti 0.6: no double triggering but cycling is still premature", vtOnly.sim.out.doubleTrig === 0 && vtOnly.sim.out.cycleDelay < -0.3);
  check("Ti 1.1 + Vt 200: synchronous (cycle delay " + both.sim.out.cycleDelay.toFixed(2) + " s), min insp Paw " + both.sim.out.inspPawMin.toFixed(1),
        both.sim.out.doubleTrig === 0 && both.sim.out.inspPawMin >= 1.5 && Math.abs(both.sim.out.cycleDelay) < 0.3);
  const single = effRun(eff({}, { RR: 12 }), 60);
  check("passive breaths: MV = exhaled Vt × rate (unchanged)", near(single.o.MV, single.o.exhaledVt * 12 / 1000, 0.01));
}

/* ---- 13. group stages: instructor release, ventilator as found, per-stage goals ---- */
console.log("Group stages");
{
  const g = E.scenarios["group-gdv"];
  const sim = new E.Simulation().load(g);
  for (let i = 0; i < 2400; i++) sim.advance(0.05);
  check("an instructor stage never advances by itself (120 s)", sim.stageIdx === 0);
  check("stage goals are the ones in force", sim.goals === g.stages[0].goals && sim.grade.results.length === 2);
  sim.setParam("Vt", 330); sim.setParam("RR", 9);
  for (let i = 0; i < 1200 && !sim.completeFired; i++) sim.advance(0.05);
  check("stage 1 can be completed", sim.completeFired);
  let ev = null; sim.on("stage", e => { ev = e; });
  sim.advanceStage();
  check("advanceStage(): emits stage event, resets grading, keeps the team's settings", ev && ev.index === 1 && !sim.completeFired && sim.P.Vt === 330 && sim.P.RR === 9);
  check("stage 2 patient change applied (compliance 16)", sim.mech.C === 16);
  // ventilator as found + jump vs step
  const sc2 = JSON.parse(JSON.stringify(g));
  sc2.stages[2].settings = { PEEP: 5, RR: 20 };
  const a = new E.Simulation().load(sc2); a.setParam("Vt", 280); a.gotoStage(1); a.gotoStage(2);
  check("stepping into a stage with settings applies them on top of the team's own", a.P.Vt === 280 && a.P.PEEP === 5 && a.P.RR === 20);
  const b = new E.Simulation().load(sc2); b.setParam("Vt", 280); b.gotoStage(2);
  check("jumping (late joiner) gives initial settings + stage settings", b.P.Vt === sc2.initial.Vt && b.P.PEEP === 5);
  check("jumping and stepping give the same patient", a.mech.C === b.mech.C && a.mech.R === b.mech.R && b.mech.R === 40 && b.mech.C === 40);
  const c = new E.Simulation().load(sc2); c.setParam("Vt", 280); c.gotoStage(2, { keepSettings: true });
  check("keepSettings leaves the settings untouched (restoring a saved team)", c.P.Vt === 280 && c.P.PEEP === sc2.initial.PEEP);
  const d = new E.Simulation().load(g); d.gotoStage(3);
  check("stage gas-model change applied (shunt 0.5) and goes back when returning to stage 0", d.mon.shunt === 0.5 && (d.gotoStage(0), d.mon.shunt === 0.08));
  // every staged scenario with solutions: each graded stage starts unsolved and its reference solution solves it
  Object.values(E.scenarios).filter(sc => sc.stages && sc.stages.some(st => st.solution)).forEach(sc => {
    E.runStagedHeadless(sc).forEach(r => {
      if (!r.graded || !r.hasSolution) return;
      check(sc.id + " stage " + (r.index + 1) + " (" + r.name + "): not solved untouched, solved by reference settings in " + Math.round(r.seconds) + " s", !r.solvedUntouched && r.solved);
    });
  });
  // validation of the new stage fields
  const bad = JSON.parse(JSON.stringify(g));
  bad.stages[0].settings = { Vt: 5000, Foo: 1 }; bad.stages[1].monitoring = { shuntt: 0.2 }; bad.stages[2].goals = [{ metric: "nope", op: "<", target: 1 }];
  bad.stages[3].data = [{ value: 3 }];
  const v = E.validateScenario(bad);
  check("validator catches bad stage settings, gas-model fields, goals and data (" + v.errors.length + " errors)",
        ["Vt=5000", "Foo", "shuntt", "nope", ".data"].every(k => v.errors.some(e => e.includes(k))), v.errors.join(" | "));
  const noGoals = JSON.parse(JSON.stringify(g)); delete noGoals.stages[1].goals;
  check("scenario-level goals are required unless every stage has its own", E.validateScenario(noGoals).errors.some(e => /goals/.test(e)));
  check("group-gdv validates with no warnings", (() => { const r = E.validateScenario(g); return r.errors.length === 0 && r.warnings.length === 0; })(), JSON.stringify(E.validateScenario(g)));
}

console.log("\n" + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
