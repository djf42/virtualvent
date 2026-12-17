/* Patient monitor panel: ECG, pleth, capnogram strips + HR / SpO2 / EtCO2 / BP numerics.
   Values come from sim.vitals (engine); waveforms from VentWaveforms. Display only. */
(function () {
  "use strict";
  const $ = id => document.getElementById(id);
  const W = window.VentWaveforms, Scope = window.VentScope, E = window.VentEngine;

  const ALARM_DEFAULTS = { hr: [40, 220], spo2: [90, 100], etco2: [25, 60], map: [60, 200] };
  const scopes = {
    ecg:   new Scope($("cEcg"),   { min: -1.3, max: 1.5, color: "#4be07a" }),
    pleth: new Scope($("cPleth"), { min: 0,    max: 1.4, color: "#4ab8ff" }),
    capno: new Scope($("cCapno"), { min: 0,    max: 60,  color: "#e8e24b", win: 16 })
  };
  /* Sweep speeds: the ECG/pleth sweep is 8 s across (25 mm/s). The capnogram runs slower, as on
     multiparameter monitors: 12.5 mm/s = 16 s across, 6.25 mm/s = 32 s across. */
  const CAPNO_WIN = { "12.5": 16, "6.25": 32 };
  let capnoSpeed = "12.5";
  const speedBtn = $("capnoSpeed");
  if (speedBtn) speedBtn.onclick = () => {
    capnoSpeed = capnoSpeed === "12.5" ? "6.25" : "12.5";
    speedBtn.textContent = capnoSpeed + " mm/s";
    scopes.capno.setWindow(CAPNO_WIN[capnoSpeed]);
  };
  let gens = null, active = false;

  function newGens() { return { ecg: new W.EcgGenerator(), pleth: new W.PlethGenerator(), capno: new W.CapnoGenerator() }; }

  function load(sim) {
    active = !!sim.hasVitals;
    $("patientMonitor").style.display = active ? "grid" : "none";
    gens = newGens();
    Object.values(scopes).forEach(s => s.reset());
  }
  function reset() { gens = newGens(); Object.values(scopes).forEach(s => s.reset()); }

  /** Called once per integration sub-step (≈250 Hz). */
  function sample(sim) {
    if (!active) return;
    const v = sim.vitals, dt = sim.lastStep, T = sim.timing();
    const insp = sim.breathClock < T.Ti + T.Tp, tExp = sim.breathClock - (T.Ti + T.Tp);
    const ecg = gens.ecg.next(dt, v.hr || 60, v.rhythm);
    const pl = gens.pleth.next(dt, gens.ecg.beat, v.pulse);
    const co = gens.capno.next(dt, { inspiring: insp, tExp, Te: T.Te, etco2: v.etco2 });
    scopes.ecg.push(sim.t, ecg); scopes.pleth.push(sim.t, pl); scopes.capno.push(sim.t, co);
  }

  const fmt = (x, d) => x == null ? "--" : x.toFixed(d || 0);
  const outside = (x, [lo, hi]) => x != null && (x < lo || x > hi);

  /** Called every animation frame. */
  function refresh(sim) {
    if (!active) return;
    const v = sim.vitals, al = { ...ALARM_DEFAULTS, ...(sim.vitalSpec.alarms || {}) };
    $("pmHr").textContent = fmt(v.hr);
    $("pmSpo2").textContent = fmt(v.spo2);
    $("pmEtco2").textContent = fmt(v.etco2);
    $("pmRr").textContent = fmt(v.rr);
    $("pmBp").textContent = v.sbp == null ? "--/--" : fmt(v.sbp) + "/" + fmt(v.dbp);
    $("pmMap").textContent = fmt(v.map);
    $("pmRhythm").textContent = (E.RHYTHMS[v.rhythm] || {}).label || v.rhythm;
    $("pmPulseNote").style.display = v.perfusing ? "none" : "block";
    $("tileHr").classList.toggle("alarm", outside(v.hr, al.hr) || v.rhythm === "vfib" || v.rhythm === "asystole" || v.rhythm === "vtach");
    $("tileSpo2").classList.toggle("alarm", v.spo2 == null || outside(v.spo2, al.spo2));
    $("tileEtco2").classList.toggle("alarm", outside(v.etco2, al.etco2));
    $("tileBp").classList.toggle("alarm", v.map == null || outside(v.map, al.map));
    scopes.capno.max = Math.max(50, Math.ceil((v.etco2 || 0) * 1.3 / 10) * 10);
  }

  window.VentMonitorUI = { load, reset, sample, refresh };
})();
