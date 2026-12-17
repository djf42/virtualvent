/* =========================================================================
   VentEngine — headless veterinary ventilator simulation engine.
   No DOM access. Runs in a browser (window.VentEngine) or Node (require).

   Pieces:
     - registries: modes, metrics, scenarios, courses
     - Simulation: respiratory mechanics + gas exchange + goal grading
     - validateScenario(): authoring-time checks
     - runHeadless(): run a scenario with no UI (tests, scenario authoring)

   Physics is documented in Physiologic_Model_Reference.docx (section refs
   below are to that document).
   ========================================================================= */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.VentEngine = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const SCHEMA_VERSION = 1;
  const DT_MAX = 0.004;                       // integration sub-step (s), §2.6

  /* ---------------------------------------------------------------------
     PARAMETER DEFINITIONS — ventilator controls a learner can adjust.
     A mode lists which of these it uses (mode.paramKeys).
     --------------------------------------------------------------------- */
  const PARAMS = {
    Vt:  { label: "Tidal vol.",   unit: "mL",    min: 20,  max: 800, step: 5,    fmt: v => v.toFixed(0) },
    Ti:  { label: "Insp. time",   unit: "s",     min: 0.3, max: 3,   step: 0.05, fmt: v => v.toFixed(2) },
    RR:  { label: "Resp. rate",   unit: "/min",  min: 6,   max: 60,  step: 1,    fmt: v => v.toFixed(0) },
    PEEP:{ label: "PEEP",         unit: "cmH₂O", min: 0,   max: 20,  step: 1,    fmt: v => v.toFixed(0) },
    FiO2:{ label: "FiO₂",         unit: "%",     min: 21,  max: 100, step: 1,    fmt: v => v.toFixed(0) },
    Tp:  { label: "Insp. pause",  unit: "s",     min: 0,   max: 0.5, step: 0.05, fmt: v => v.toFixed(2) },
    wave:{ label: "Flow pattern", select: [["square", "Square"], ["ramp", "Descending"]] },
    trig:{ label: "Trigger sens.", unit: "cmH₂O", min: 0.5, max: 10, step: 0.5, fmt: v => v.toFixed(1), optional: true }
  };

  const PARAM_DEFAULTS = { Vt: 100, Ti: 1.0, RR: 15, PEEP: 3, FiO2: 40, Tp: 0, wave: "square", trig: 2 };

  /* ---------------------------------------------------------------------
     PATIENT EFFORT (inspiratory muscle pressure, Pmus) and TRIGGERING.
     Effort recurs at a spontaneous rate; its shape is a linear rise followed by an
     exponential relaxation rescaled to reach exactly zero at `dur`. peak = 0 means no effort
     (a fully passive patient), which reproduces the original model exactly.
     --------------------------------------------------------------------- */
  // Effort shape (§2.10): during neural inspiration (ti, s) Pmus rises as a quarter sine to its peak at the END of
  // neural Ti, then the muscles relax exponentially (tau relaxTau), rescaled to reach 0 after `relax` seconds.
  const EFFORT_DEFAULTS = { peak: 0, rate: 20, ti: 0.9, relax: 0.4, relaxTau: 0.12, offset: 0.5 };
  const INSP_MIN_SKIP = 0.05;                      // s; ignore the first 50 ms of inspiration (trigger transient)
  const NEURAL_TI_MIN = 0.2, NEURAL_TI_MAX = 3.0, NEURAL_TI_MAX_DUTY = 0.8;   // whole effort (ti + relax) ≤ 80 % of its cycle
  const TRIGGER_LOCKOUT = 0.10;     // s after the end of inspiration before a new trigger is accepted
  const ASYNC_WINDOW = 30;          // s, rolling window for missed / double-trigger counts

  /* ---------------------------------------------------------------------
     MODES — a mode supplies the inspiratory flow rule (§2.3).
       paramKeys:        controls it uses, in display order
       inspiratoryFlow:  (sim, tInsp, T) -> flow in L/s during inspiration
       peakInspFlow:     (P, T) -> L/s, used only to size the flow scope
     To add PC/AC, SIMV, PS: register another mode here. The timing,
     expiration, measurement, gas exchange and grading are shared.
     --------------------------------------------------------------------- */
  const modes = {};
  function registerMode(m) { modes[m.id] = m; }

  registerMode({
    id: "VC",
    label: "VC/AC",
    paramKeys: ["Vt", "Ti", "RR", "PEEP", "FiO2", "Tp", "wave", "trig"],
    inspiratoryFlow(sim, tInsp, T) {
      const VtL = sim.P.Vt / 1000;
      if (sim.P.wave === "square") return VtL / T.Ti;
      return Math.max(0, (2 * VtL / T.Ti) * (1 - tInsp / T.Ti));   // descending ramp
    },
    peakInspFlow(P, T) { return (P.wave === "square" ? 1 : 2) * (P.Vt / 1000) / T.Ti; }
  });

  /* ---------------------------------------------------------------------
     METRICS — measured outputs a goal can test. get(out, P) -> number.
     --------------------------------------------------------------------- */
  const metrics = {
    deliveredVt: { label: "Delivered Vt", unit: "mL",    get: o => o.deliveredVt },
    exhaledVt:   { label: "Exhaled Vt",   unit: "mL",    get: o => o.exhaledVt },
    PIP:         { label: "PIP",          unit: "cmH₂O", get: o => o.PIP },
    Pplat:       { label: "Plateau",      unit: "cmH₂O", get: o => o.Pplat },
    Pmean:       { label: "Mean Paw",     unit: "cmH₂O", get: o => o.Pmean },
    autoPEEP:    { label: "Auto-PEEP",    unit: "cmH₂O", get: o => o.autoPEEP },
    totalPEEP:   { label: "Total PEEP",   unit: "cmH₂O", get: (o, P) => P.PEEP + o.autoPEEP },
    drivingP:    { label: "Driving pressure", unit: "cmH₂O", get: o => o.drivingP },
    MV:          { label: "Minute vent.", unit: "L/min", get: o => o.MV },
    etco2:       { label: "EtCO₂",        unit: "mmHg",  get: o => o.etco2 },
    spo2:        { label: "SpO₂",         unit: "%",     get: o => o.spo2 },
    rateTotal:   { label: "Total rate",   unit: "/min",  get: o => o.rateTotal },
    assistFrac:  { label: "Patient-triggered fraction", unit: "", get: o => o.assistFrac },
    ineffective: { label: "Missed efforts (30 s)", unit: "", get: o => o.ineffective },
    doubleTrig:  { label: "Double triggers (30 s)", unit: "", get: o => o.doubleTrig },
    inspPawMin:  { label: "Lowest airway pressure in inspiration", unit: "cmH₂O", get: o => o.inspPawMin },
    neuralTi:    { label: "Neural inspiratory time", unit: "s", get: o => o.neuralTi },
    cycleDelay:  { label: "Cycle delay (vent Ti − neural Ti)", unit: "s", get: o => o.cycleDelay },
    hr:          { label: "Heart rate",   unit: "/min",  get: o => o.hr },
    sbp:         { label: "Systolic BP",  unit: "mmHg",  get: o => o.sbp },
    dbp:         { label: "Diastolic BP", unit: "mmHg",  get: o => o.dbp },
    map:         { label: "MAP",          unit: "mmHg",  get: o => o.map }
  };
  function registerMetric(key, def) { metrics[key] = def; }

  const GAS_METRICS = new Set(["etco2", "spo2"]);
  const OPS = ["<", "<=", ">", ">=", "between"];

  function goalText(g) {
    const m = metrics[g.metric];
    if (g.op === "between") return `${m.label} ${g.target[0]}–${g.target[1]} ${m.unit}`;
    const opTxt = { "<": "<", "<=": "≤", ">": ">", ">=": "≥" }[g.op];
    return `${m.label} ${opTxt} ${g.target} ${m.unit}`;
  }
  function goalPass(g, v) {
    if (v == null || isNaN(v)) return false;
    switch (g.op) {
      case "<":  return v <  g.target;
      case "<=": return v <= g.target;
      case ">":  return v >  g.target;
      case ">=": return v >= g.target;
      case "between": return v >= g.target[0] && v <= g.target[1];
    }
    return false;
  }

  /* ---------------------------------------------------------------------
     GAS-EXCHANGE DEFAULTS (§3.2, §4.5). A scenario's `monitoring` object
     overrides any subset of these; its presence turns the gas layer on.
     --------------------------------------------------------------------- */
  const MONITORING_DEFAULTS = {
    vco2PerKg: 6, dsPerKg: 2, apparatusMl: 4, aEt: 3, tauCO2: 35,
    shunt: 0.5, hb: 12, optPEEP: 10, maxRec: 0.6, overPEEP: 16, coPerKg: 160, tauO2: 12
  };

  /* ---------------------------------------------------------------------
     VITALS (patient monitor values). Each value is either PROGRAMMED in the
     scenario (a number) or comes from the PATIENT MODEL:
       spo2, etco2:  "model" (gas-exchange layer) or a number. When the scenario
                     has a `monitoring` block they default to "model".
       hr, sbp, dbp: programmed baselines; `coupling` (true or an object of
                     COUPLING_DEFAULTS overrides) adds physiologic effects from the model:
                     hypoxemia raises HR, mean airway pressure lowers BP.
       rhythm:       one of RHYTHMS. Non-perfusing rhythms (or perfusing:false, e.g. PEA)
                     give no pulse: BP and SpO2 read null and the pleth goes flat.
     HR/BP move toward their targets with a first-order lag (tauHemo).
     --------------------------------------------------------------------- */
  const RHYTHMS = {
    sinus:    { label: "Sinus rhythm",             perfusing: true },
    afib:     { label: "Atrial fibrillation",      perfusing: true },
    vtach:    { label: "Ventricular tachycardia",  perfusing: true },
    vfib:     { label: "Ventricular fibrillation", perfusing: false },
    asystole: { label: "Asystole",                 perfusing: false }
  };
  const VITALS_DEFAULTS = { hr: 90, rhythm: "sinus", sbp: 120, dbp: 80, coupling: false };
  const COUPLING_DEFAULTS = { hypoxSlope: 1.5, hypoxBelow: 92, mapSlope: 1.0, mapAbove: 8, tauHemo: 6 };
  const VITAL_FIELDS = ["hr", "rhythm", "perfusing", "sbp", "dbp", "spo2", "etco2", "coupling", "alarms"];

  function so2f(pao2) { const p = Math.max(1, pao2); return 1 / (1 + (23400 / (p * p * p + 150 * p))); }   // §4.4
  function recruitF(peep, opt, mx, over) {                                                                 // §4.2
    if (peep <= opt) return mx * (peep / opt);
    if (peep <= over) return mx;
    return mx * Math.max(0, 1 - (peep - over) / opt);
  }

  /* =====================================================================
     SIMULATION
     ===================================================================== */
  class Simulation {
    constructor() {
      this.listeners = {};
      this.P = { ...PARAM_DEFAULTS };
      this.mech = { C: 12, R: 20 };
      this.scenario = null;
      this.mode = modes.VC;
      this.mon = null;
      this.weight = 10;
      this._resetState();
    }

    /* ---- events: "breath" ({out, grade}), "complete" ({out, grade}), "reset" ---- */
    on(evt, fn) { (this.listeners[evt] = this.listeners[evt] || []).push(fn); return this; }
    emit(evt, payload) { (this.listeners[evt] || []).forEach(fn => fn(payload)); }

    _resetState() {
      Object.assign(this, {
        t: 0, breathClock: 0, V: 0, flow: 0, paw: 0,
        pipMax: -1e9, inspMin: 1e9, pmeanSum: 0, pmeanN: 0, vPeak: 0, vEEprev: 0,
        prevPIP: null, prevAuto: null, stable: false, passStreak: 0, completeFired: false,
        PaCO2: 40, EtCO2: 37, SpO2: 98, paco2Target: 40, prevEtco2: null, prevSpo2: null,
        stageIdx: -1, stageT0: 0, hrS: 90, sbpS: 120, dbpS: 80, vitals: null,
        pmus: 0, effortOnset: -1e9, effortNext: 0, effortOpen: null, unansweredT: [], doubleT: [],
        durHist: [], exhHist: [], trigHist: [], stackInspMin: null, breathT0: 0, breathEffort: null, curKind: "time", cycleMarked: false
      });
      this.out = { PIP: null, Pplat: null, Pmean: null, deliveredVt: null, exhaledVt: null, autoPEEP: 0,
                   drivingP: null, MV: null, IE: "–", tau: null, etco2: null, spo2: null,
                   hr: null, sbp: null, dbp: null, map: null,
                   rateTotal: null, assistFrac: 0, ineffective: 0, doubleTrig: 0, trigKind: "–", neuralTi: null, cycleDelay: null };
      this.grade = null;
    }

    /* ---- scenario loading ---- */
    load(scenario) {
      const { errors } = validateScenario(scenario);
      if (errors.length) throw new Error("Invalid scenario '" + (scenario && scenario.id) + "':\n - " + errors.join("\n - "));
      this.scenario = scenario;
      this.mode = modes[scenario.mode || "VC"];
      this.weight = scenario.patient.weightKg || 10;
      this.mon = scenario.monitoring ? { ...MONITORING_DEFAULTS, ...scenario.monitoring } : null;
      this.resetSettings();
      return this;
    }

    /** Restore initial settings and restart the run (what the Reset button does). */
    resetSettings() {
      const st0 = this.scenario.stages && this.scenario.stages[0];
      this.P = { ...PARAM_DEFAULTS, ...this.scenario.initial, ...((st0 && st0.settings) || {}) };
      this._resetState();
      this._initStages();      // patient, vitals and gas-model state for stage 0
      this._initGas();
      this._computeVitals();
      this.grade = this.evaluate();
      this.emit("reset", {});
    }

    /* ---- stages: ordered phases of a scenario that change the patient/vitals over time ---- */
    get stage() { const st = this.scenario && this.scenario.stages; return st && this.stageIdx >= 0 ? st[this.stageIdx] : null; }

    _initStages() {
      const sc = this.scenario;
      this.mech = { C: sc.patient.compliance, R: sc.patient.resistance };
      const pp = sc.patient;
      this.effort = { ...EFFORT_DEFAULTS, peak: pp.effort || 0, rate: pp.spontRate || EFFORT_DEFAULTS.rate, ti: pp.neuralTi || EFFORT_DEFAULTS.ti };
      this.effortTi = this.effort.ti;
      this.effortNext = this.effort.offset;
      this.hasEffort = !!(sc.sandbox || pp.effort > 0 || (sc.stages && sc.stages.some(s => s.patient && s.patient.effort > 0)));
      this.vitalSpec = { ...VITALS_DEFAULTS, ...(sc.vitals || {}) };
      this.hasVitals = !!sc.vitals || !!(sc.stages && sc.stages.some(s => s.vitals));
      this.mon = sc.monitoring ? { ...MONITORING_DEFAULTS, ...sc.monitoring } : null;
      this.stageIdx = -1;
      if (sc.stages && sc.stages.length) { this._applyStageEffects(sc.stages[0]); this.stageIdx = 0; this.stageT0 = this.t; }
      const tg = this._vitalTargets();
      this.hrS = tg.hr; this.sbpS = tg.sbp; this.dbpS = tg.dbp;
      this._computeVitals();
    }
    /** Patient / vitals / gas-model changes a stage makes (cumulative: each stage builds on the previous one). */
    _applyStageEffects(st) {
      if (st.vitals) Object.assign(this.vitalSpec, st.vitals);
      if (st.monitoring && this.mon) Object.assign(this.mon, st.monitoring);
      if (st.patient) {
        if (st.patient.compliance != null) this.mech.C = st.patient.compliance;
        if (st.patient.resistance != null) this.mech.R = st.patient.resistance;
        if (st.patient.effort != null) this.effort.peak = st.patient.effort;
        if (st.patient.spontRate != null) this.effort.rate = st.patient.spontRate;
        if (st.patient.neuralTi != null) this.effort.ti = st.patient.neuralTi;
      }
    }
    _enterStage(i, announce) { this.gotoStage(i, { announce }); }

    /**
     * Move to stage i (any direction; used for automatic advance, instructor release and late joiners).
     * The patient state is rebuilt from the scenario plus stages 0..i, so jumping straight to stage 3 gives
     * the same patient as stepping through. Ventilator settings:
     *   - stepping forward one stage: the learner keeps their settings unless the stage has `settings`
     *     ("ventilator as found"), which are applied on top;
     *   - jumping (or opts.fromInitial): initial settings plus every stage's `settings` up to i;
     *   - opts.keepSettings: never touch the settings (e.g. restoring a saved session).
     */
    gotoStage(i, opts) {
      opts = opts || {};
      const sc = this.scenario, stages = sc.stages || [];
      if (!(i >= 0 && i < stages.length)) return false;
      const step = i === this.stageIdx + 1 && !opts.fromInitial;
      // rebuild patient from the scenario base
      const pp = sc.patient;
      this.mech = { C: pp.compliance, R: pp.resistance };
      Object.assign(this.effort, { peak: pp.effort || 0, rate: pp.spontRate || EFFORT_DEFAULTS.rate, ti: pp.neuralTi || EFFORT_DEFAULTS.ti });
      this.vitalSpec = { ...VITALS_DEFAULTS, ...(sc.vitals || {}) };
      if (sc.monitoring) this.mon = { ...MONITORING_DEFAULTS, ...sc.monitoring };
      for (let j = 0; j <= i; j++) this._applyStageEffects(stages[j]);
      if (!opts.keepSettings) {
        if (step) { if (stages[i].settings) Object.assign(this.P, stages[i].settings); }
        else {
          this.P = { ...PARAM_DEFAULTS, ...sc.initial };
          for (let j = 0; j <= i; j++) if (stages[j].settings) Object.assign(this.P, stages[j].settings);
        }
      }
      this.stageIdx = i; this.stageT0 = this.t;
      // a new stage is a new challenge: grading starts again
      this.passStreak = 0; this.completeFired = false; this.stable = false; this.prevPIP = null; this.prevAuto = null;
      this.grade = this.evaluate();
      if (opts.announce !== false) this.emit("stage", { index: i, stage: stages[i], count: stages.length });
      return true;
    }
    advanceStage() { return this.gotoStage(this.stageIdx + 1); }
    /** Goals in force now: the current stage's own goals if it has them, otherwise the scenario's. */
    get goals() { const st = this.stage; return (st && st.goals) || (this.scenario && this.scenario.goals) || []; }
    /** Ventilator controls in force now: scenario controls, with the current stage's overrides on top. */
    get controls() { const st = this.stage; return { ...((this.scenario && this.scenario.controls) || {}), ...((st && st.controls) || {}) }; }

    /** Advance to the next stage if the current stage's `until` condition is met. */
    _checkStage(atBreath) {
      const st = this.scenario.stages;
      if (!st || this.stageIdx < 0 || this.stageIdx >= st.length - 1) return;
      const u = st[this.stageIdx].until; if (!u || u === "instructor") return;   // instructor stages wait for gotoStage()
      let done = false;
      if (u.time != null) done = (this.t - this.stageT0) >= u.time;
      else if (atBreath && u.metric) done = goalPass(u, metrics[u.metric].get(this.out, this.P));
      if (done) this._enterStage(this.stageIdx + 1, true);
    }

    setParam(key, val) { this.P[key] = val; }

    /** Live changes (sandbox controls, tests). Mechanics take effect on the next sub-step. */
    setPatient(p) {
      if (p.compliance != null) this.mech.C = p.compliance;
      if (p.resistance != null) this.mech.R = p.resistance;
      if (p.weightKg != null) this.weight = p.weightKg;
      if (p.effort != null) this.effort.peak = p.effort;
      if (p.spontRate != null) this.effort.rate = p.spontRate;
      if (p.neuralTi != null) this.effort.ti = p.neuralTi;
    }
    /** Neural Ti actually used for the current effort (latched at effort onset, capped at 80 % of the effort cycle). */
    get neuralTi() { return this.effortTi; }
    /** Merge into the running vitals spec (same fields as scenario.vitals). */
    setVitals(patch) { Object.assign(this.vitalSpec, patch); this.hasVitals = true; this._computeVitals(); }
    /** Change gas-exchange parameters (no effect if the scenario has no monitoring block). */
    setMonitoring(patch) { if (this.mon) Object.assign(this.mon, patch); }

    /* ---- timing (§2.2) ---- */
    timing() {
      const Tcyc0 = 60 / this.P.RR, insp = this.P.Ti + this.P.Tp, Te = Math.max(0.15, Tcyc0 - insp);
      return { Tcyc: insp + Te, Te, insp, Ti: this.P.Ti, Tp: this.P.Tp };
    }

    /* ---- one integration sub-step (§2.6) ---- */
    step(dt) {
      const T = this.timing(), C_L = this.mech.C / 1000, bc = this.breathClock;
      const pm = this._pmus(); this.pmus = pm;
      if (this.effortOpen && bc >= T.insp && pm > this.effortOpen.expPeak) this.effortOpen.expPeak = pm;   // effort available to the trigger
      let flow;
      if (bc < T.Ti) flow = this.mode.inspiratoryFlow(this, bc, T);
      else if (bc < T.Ti + T.Tp) flow = 0;
      else {                                                       // expiration (§2.4); effort slows it and can stop it
        const net = (this.V / 1000) / C_L - pm;
        flow = net > 0 ? -net / this.mech.R : 0;
      }
      this.V += flow * 1000 * dt; if (this.V < 0) this.V = 0;
      this.flow = flow;
      this.paw = this.P.PEEP + (this.V / 1000) / C_L + this.mech.R * flow - pm;   // equation of motion with Pmus (§2.1, §2.10)
      if (bc < T.Ti) { if (this.paw > this.pipMax) this.pipMax = this.paw; if (this.V > this.vPeak) this.vPeak = this.V; }
      if (bc >= INSP_MIN_SKIP && bc < T.Ti && this.paw < this.inspMin) this.inspMin = this.paw;   // flow starvation (skip trigger transient)
      this.pmeanSum += this.paw * dt; this.pmeanN += dt;
      if (this.mon) this._updateGas(dt);
      this._updateVitals(dt);
      this.breathClock += dt; this.t += dt;
      if (this.scenario.stages) this._checkStage(false);

      const bc2 = this.breathClock;
      if (!this.cycleMarked && bc2 >= T.Ti) { this.cycleMarked = true; this.emit("cycle", { t: this.t }); }
      let kind = null;
      if (this.effort.peak > 0 && bc2 >= T.insp + TRIGGER_LOCKOUT && pm - (this.V / 1000) / C_L >= this.P.trig) kind = "patient";
      else if (bc2 >= T.Tcyc) kind = "time";
      if (kind) {
        this._finalize(T, C_L, kind === "time" ? T.Tcyc : bc2, kind);
        this.breathClock = kind === "time" ? bc2 - T.Tcyc : 0;
        this.vEEprev = this.V; this.pipMax = -1e9; this.inspMin = 1e9; this.pmeanSum = 0; this.pmeanN = 0; this.vPeak = 0;
        this.cycleMarked = false;
        // remember which effort this breath belongs to, so cycle timing can be judged against the end of that effort
        this.breathT0 = this.t - this.breathClock;
        this.breathEffort = this.effortOpen ? { onset: this.effortOnset, ti: this.effortTi } : null;
        this.emit("trigger", { kind, t: this.t });
      }
    }

    /* ---- patient effort: Pmus(t) and bookkeeping of answered / unanswered efforts (§2.10) ---- */
    _pmus() {
      const e = this.effort;
      if (!(e.peak > 0)) return 0;
      const t = this.t;
      if (t >= this.effortNext) {
        this._closeEffort();
        this.effortOnset = (t - this.effortNext > 0.05) ? t : this.effortNext;      // restarting after peak was 0
        this.effortNext = this.effortOnset + 60 / e.rate;
        this.effortOpen = { triggered: false, expPeak: 0 };
        // latch the shape for this effort so live changes never cut an effort in half
        this.effortTi = Math.max(0.1, Math.min(Math.max(e.ti, NEURAL_TI_MIN), NEURAL_TI_MAX, NEURAL_TI_MAX_DUTY * 60 / e.rate - e.relax));
      }
      const ts = t - this.effortOnset;
      if (ts < 0) return 0;
      const ti = this.effortTi;
      if (ts < ti) return e.peak * Math.sin(0.5 * Math.PI * ts / ti);
      if (ts > ti + e.relax) { this._closeEffort(); return 0; }
      const z = Math.exp(-e.relax / e.relaxTau);
      return e.peak * (Math.exp(-(ts - ti) / e.relaxTau) - z) / (1 - z);
    }
    _closeEffort() {
      // "missed" = the effort peaked while the ventilator was in expiration (free to trigger) and nothing answered it
      if (this.effortOpen && !this.effortOpen.triggered && this.effortOpen.expPeak >= 0.5 * this.effort.peak) this.unansweredT.push(this.t);
      this.effortOpen = null;
    }

    /** Advance real time by dt seconds (caller should cap dt). onSample(sim) fires after each sub-step. */
    advance(dt, onSample) {
      if (!(dt > 0)) return;
      const n = Math.max(1, Math.ceil(dt / DT_MAX)), h = dt / n;
      this.lastStep = h;
      for (let i = 0; i < n; i++) { this.step(h); if (onSample) onSample(this); }
    }

    /* ---- end-of-breath measurements (§2.5) ---- */
    _finalize(T, C_L, dur, kind) {
      const autoPEEP = (this.V / 1000) / C_L;
      const delivered = Math.max(0, this.vPeak - this.vEEprev);
      const exhaled = Math.max(0, this.vPeak - this.V);
      this.durHist.push(dur); if (this.durHist.length > 4) this.durHist.shift();
      const actualRR = 60 / (this.durHist.reduce((a, b) => a + b, 0) / this.durHist.length);   // total rate (set + patient-triggered)
      // ventilation over the last 4 breaths (volume exhaled / time), so a stacked pair is counted correctly
      this.exhHist.push({ exh: exhaled, dur }); if (this.exhHist.length > 4) this.exhHist.shift();
      const sumDur = this.exhHist.reduce((a, b) => a + b.dur, 0);
      const ventPerMin = (f) => this.exhHist.reduce((a, b) => a + f(b.exh), 0) / sumDur * 60 / 1000;   // L/min
      // a breath cut short by a double trigger (second trigger in the same effort) was never exhaled: it is "stacked"
      const stacked = kind === "patient" && !!this.effortOpen && this.effortOpen.triggered;
      this.trigHist.push(this.curKind === "patient" ? 1 : 0); if (this.trigHist.length > 6) this.trigHist.shift();
      if (kind === "patient" && this.effortOpen) {                  // answered effort; a second trigger in the same effort = double trigger
        if (this.effortOpen.triggered) this.doubleT.push(this.t); else this.effortOpen.triggered = true;
      }
      const recent = a => { while (a.length && a[0] < this.t - ASYNC_WINDOW) a.shift(); return a.length; };
      const kindOfBreath = this.curKind; this.curKind = kind;
      const prevOut = this.out;
      let inspMin = this.inspMin < 1e8 ? this.inspMin : null;
      if (this.stackInspMin != null && inspMin != null) inspMin = Math.min(inspMin, this.stackInspMin);
      this.stackInspMin = stacked ? inspMin : null;
      this.out = {
        PIP: this.pipMax,
        inspPawMin: inspMin,
        Pplat: this.P.PEEP + (this.vPeak / 1000) / C_L,
        Pmean: this.pmeanN > 0 ? this.pmeanSum / this.pmeanN : null,
        deliveredVt: delivered, exhaledVt: exhaled, autoPEEP,
        drivingP: (this.vPeak / 1000) / C_L - autoPEEP,
        MV: ventPerMin(x => x),
        IE: ieStr({ Te: Math.max(0.01, dur - T.insp), insp: T.insp }), tau: this.mech.R * C_L,
        rateTotal: actualRR, trigKind: kindOfBreath,
        assistFrac: this.trigHist.reduce((a, b) => a + b, 0) / this.trigHist.length,
        ineffective: recent(this.unansweredT), doubleTrig: recent(this.doubleT),
        // cycle synchrony: + = ventilator still inflating after the patient stopped (delayed cycling),
        //                  − = ventilator cycled while the patient is still inhaling (premature cycling)
        neuralTi: this.effort.peak > 0 ? this.effortTi : null,
        // measured from the end of the patient's neural inspiration to the end of the ventilator's inspiration,
        // so it includes the trigger delay; falls back to vent Ti − neural Ti when the breath has no effort to pair with
        cycleDelay: !(this.effort.peak > 0) ? null
          : this.breathEffort ? (this.breathT0 + T.insp) - (this.breathEffort.onset + this.breathEffort.ti) : T.insp - this.effortTi,
        etco2: this.mon ? this.vitals.etco2 : null, spo2: this.mon ? this.vitals.spo2 : null,
        hr: this.vitals.hr, sbp: this.vitals.sbp, dbp: this.vitals.dbp, map: this.vitals.map
      };
      if (stacked && prevOut && prevOut.PIP != null) {    // keep showing the last complete breath; the stacked pair reports on its second breath
        for (const k of ["PIP", "Pplat", "Pmean", "deliveredVt", "exhaledVt", "autoPEEP", "drivingP", "IE"]) this.out[k] = prevOut[k];
      }
      if (this.mon) {                                       // CO2 target from recent alveolar ventilation (§3.1)
        const m = this.mon, VCO2 = m.vco2PerKg * this.weight, Vd = m.dsPerKg * this.weight + m.apparatusMl;
        const VA = ventPerMin(x => Math.max(0, x - Vd));
        this.paco2Target = VA > 1e-6 ? Math.min(200, 0.863 * VCO2 / VA) : 200;
      }
      let gasStable = true;
      if (this.mon) {
        gasStable = this.prevEtco2 != null && Math.abs(this.EtCO2 - this.prevEtco2) < 0.4 && Math.abs(this.SpO2 - this.prevSpo2) < 0.4;
        this.prevEtco2 = this.EtCO2; this.prevSpo2 = this.SpO2;
      }
      this.stable = this.prevPIP != null && Math.abs(this.out.PIP - this.prevPIP) < 0.25 &&
                    Math.abs(autoPEEP - (this.prevAuto || 0)) < 0.25 && gasStable;
      this.prevPIP = this.out.PIP; this.prevAuto = autoPEEP;

      this.grade = this.evaluate();
      if (this.grade.status === "stabilizing") this.passStreak = 0;
      else if (this.grade.allPass) this.passStreak++;
      else this.passStreak = 0;
      this.grade.passStreak = this.passStreak;
      this.emit("breath", { out: this.out, grade: this.grade });
      if (this.scenario.stages) this._checkStage(true);
      if (this.passStreak >= 2 && !this.completeFired) {
        this.completeFired = true;
        this.emit("complete", { out: this.out, grade: this.grade });
      }
    }

    /** Score the current outputs against the scenario goals. */
    evaluate() {
      const goals = this.goals;
      const results = goals.map(g => {
        const value = metrics[g.metric].get(this.out, this.P);
        return { goal: g, value, pass: goalPass(g, value) };
      });
      const allPass = results.length > 0 && results.every(r => r.pass);
      const status = !this.stable ? "stabilizing" : allPass ? "met" : "unmet";
      return { stable: this.stable, results, allPass, status, passStreak: this.passStreak };
    }

    /* ---- gas exchange (§3, §4) ---- */
    _spo2Target(paco2, fio2pct, peep) {
      const m = this.mon;
      const PAO2 = (fio2pct / 100) * 713 - paco2 / 0.8;                                  // alveolar gas equation
      const eff = m.shunt * (1 - recruitF(peep, m.optPEEP, m.maxRec, m.overPEEP));
      const CcO2 = 1.34 * m.hb * so2f(PAO2) + 0.003 * PAO2;
      const VO2 = (m.vco2PerKg * this.weight) / 0.8;
      const CO_dl = (m.coPerKg * this.weight / 1000) * 10;
      const Cav = CO_dl > 1e-6 ? VO2 / CO_dl : 5;
      const CaO2 = eff < 0.999 ? CcO2 - (eff / (1 - eff)) * Cav : 0;                     // venous admixture
      return Math.max(0, Math.min(100, CaO2 / (1.34 * m.hb) * 100));
    }
    _updateGas(dt) {
      const m = this.mon;
      this.PaCO2 += (this.paco2Target - this.PaCO2) * (1 - Math.exp(-dt / m.tauCO2));
      this.EtCO2 = Math.max(0, this.PaCO2 - m.aEt);
      const spT = this._spo2Target(this.PaCO2, this.P.FiO2, this.P.PEEP);
      this.SpO2 += (spT - this.SpO2) * (1 - Math.exp(-dt / m.tauO2));
    }
    _initGas() {
      const m = this.mon; if (!m) return;
      const VCO2 = m.vco2PerKg * this.weight, Vd = m.dsPerKg * this.weight + m.apparatusMl;
      const VA = Math.max(0, this.P.Vt - Vd) * this.P.RR / 1000;
      this.paco2Target = VA > 1e-6 ? Math.min(200, 0.863 * VCO2 / VA) : 200;
      this.PaCO2 = this.paco2Target; this.EtCO2 = Math.max(0, this.PaCO2 - m.aEt);
      this.SpO2 = this._spo2Target(this.PaCO2, this.P.FiO2, this.P.PEEP);
      this.out.etco2 = this.EtCO2; this.out.spo2 = this.SpO2;
    }

    /* ---- vitals (see VITALS block above) ---- */
    _modelSpo2() { return this.mon ? this.SpO2 : (typeof this.vitalSpec.spo2 === "number" ? this.vitalSpec.spo2 : 98); }
    _couplingParams() {
      const c = this.vitalSpec.coupling;
      return c ? { ...COUPLING_DEFAULTS, ...(typeof c === "object" ? c : {}) } : null;
    }
    _vitalTargets() {
      const sp = this.vitalSpec, c = this._couplingParams();
      let hr = sp.hr, sbp = sp.sbp, dbp = sp.dbp;
      if (c) {
        hr += c.hypoxSlope * Math.max(0, c.hypoxBelow - this._modelSpo2());
        const shift = c.mapSlope * Math.max(0, (this.out.Pmean || 0) - c.mapAbove);
        sbp -= shift; dbp -= shift;
      }
      dbp = Math.max(10, dbp); sbp = Math.max(dbp + 5, sbp);
      return { hr, sbp, dbp, tau: c ? c.tauHemo : COUPLING_DEFAULTS.tauHemo };
    }
    _updateVitals(dt) {
      const tg = this._vitalTargets(), a = 1 - Math.exp(-dt / tg.tau);
      this.hrS += (tg.hr - this.hrS) * a; this.sbpS += (tg.sbp - this.sbpS) * a; this.dbpS += (tg.dbp - this.dbpS) * a;
      this._computeVitals();
    }
    _computeVitals() {
      const sp = this.vitalSpec, r = RHYTHMS[sp.rhythm] || RHYTHMS.sinus;
      const perf = sp.perfusing != null ? !!sp.perfusing : r.perfusing;
      const useSpo2Model = sp.spo2 === "model" || (sp.spo2 == null && this.mon);
      const useCo2Model = sp.etco2 === "model" || (sp.etco2 == null && this.mon);
      const spo2 = useSpo2Model ? this.SpO2 : (sp.spo2 == null ? 98 : sp.spo2);
      const etco2 = useCo2Model ? this.EtCO2 : (sp.etco2 == null ? 38 : sp.etco2);
      const T = this.timing();
      this.vitals = {
        rhythm: sp.rhythm, perfusing: perf,
        hr: sp.rhythm === "asystole" ? 0 : sp.rhythm === "vfib" ? null : this.hrS,
        sbp: perf ? this.sbpS : null, dbp: perf ? this.dbpS : null,
        map: perf ? this.dbpS + (this.sbpS - this.dbpS) / 3 : null,
        spo2: perf ? spo2 : null, etco2,
        pulse: perf ? Math.max(0.15, Math.min(1.6, (this.sbpS - this.dbpS) / 40)) : 0,
        rr: 60 / T.Tcyc
      };
    }

    /** Suggested scope ranges for the current settings (UI helper). */
    suggestedScales() {
      const P = this.P, T = this.timing();
      const vmax = Math.max(120, Math.ceil((P.Vt * 1.5) / 50) * 50);
      const pmax = Math.max(this.hasEffort ? 20 : 40, Math.ceil(((this.out.PIP || 0) + 6) / 10) * 10);
      const inspPeak = this.mode.peakInspFlow ? this.mode.peakInspFlow(P, T) * 60 : 60;
      const expPeak = (P.Vt / 1000) / (this.mech.C / 1000) / this.mech.R * 60;
      const fmax = Math.max(60, Math.ceil(1.15 * Math.max(inspPeak, expPeak) / 30) * 30);
      return { vmax, pmax, fmax };
    }
  }

  function ieStr(T) { const e = T.Te / T.insp; return e >= 1 ? "1 : " + e.toFixed(1) : (1 / e).toFixed(1) + " : 1"; }

  /* =====================================================================
     SCENARIO / COURSE REGISTRIES
     ===================================================================== */
  const scenarios = {}, courses = {};
  function registerScenario(sc) { scenarios[sc.id] = sc; return sc; }
  function registerCourse(c) { courses[c.id] = c; return c; }

  /** Authoring-time checks. Returns {errors:[], warnings:[]}. */
  function validateScenario(sc) {
    const errors = [], warnings = [];
    if (!sc || typeof sc !== "object") return { errors: ["scenario is not an object"], warnings };
    const need = (cond, msg) => { if (!cond) errors.push(msg); };
    const checkNeuralTi = (pt, rate, where) => {
      const ti = pt.neuralTi; if (ti == null) return;
      if (!(ti >= NEURAL_TI_MIN && ti <= NEURAL_TI_MAX)) { errors.push(where + ".neuralTi must be " + NEURAL_TI_MIN + "–" + NEURAL_TI_MAX + " s"); return; }
      const cyc = 60 / (rate || EFFORT_DEFAULTS.rate);
      const lim = NEURAL_TI_MAX_DUTY * cyc - EFFORT_DEFAULTS.relax;
      if (ti > lim) warnings.push(where + ".neuralTi " + ti + " s leaves no room to relax before the next effort (cycle " + cyc.toFixed(2) + " s); it will be shortened to " + lim.toFixed(2) + " s");
    };
    need(typeof sc.id === "string" && sc.id, "id (string) is required");
    need(typeof sc.title === "string", "title (string) is required");
    const mode = modes[sc.mode || "VC"];
    need(!!mode, "unknown mode '" + sc.mode + "' (registered: " + Object.keys(modes).join(", ") + ")");
    need(sc.patient && typeof sc.patient.compliance === "number" && sc.patient.compliance > 0, "patient.compliance must be a positive number (mL/cmH2O)");
    need(sc.patient && typeof sc.patient.resistance === "number" && sc.patient.resistance > 0, "patient.resistance must be a positive number");
    need(sc.initial && typeof sc.initial === "object", "initial (settings object) is required");
    if (sc.patient) {
      if (sc.patient.effort != null && !(sc.patient.effort >= 0 && sc.patient.effort <= 40)) errors.push("patient.effort must be 0–40 (cmH2O)");
      if (sc.patient.spontRate != null && !(sc.patient.spontRate >= 2 && sc.patient.spontRate <= 120)) errors.push("patient.spontRate must be 2–120 (/min)");
      checkNeuralTi(sc.patient, sc.patient.spontRate, "patient");
    }
    if (mode && sc.initial) {
      mode.paramKeys.forEach(k => { if (sc.initial[k] == null && PARAM_DEFAULTS[k] == null) errors.push("initial." + k + " is missing"); });
      Object.keys(sc.initial).forEach(k => {
        if (!PARAMS[k]) errors.push("initial." + k + " is not a known parameter");
        else if (!mode.paramKeys.includes(k)) warnings.push("initial." + k + " is not used by mode " + mode.id);
        else if (PARAMS[k].min != null) {
          const cfg = (sc.controls && sc.controls[k]) || {};
          const lo = cfg.min != null ? cfg.min : PARAMS[k].min, hi = cfg.max != null ? cfg.max : PARAMS[k].max;
          if (sc.initial[k] < lo || sc.initial[k] > hi) warnings.push("initial." + k + "=" + sc.initial[k] + " is outside its control range " + lo + "–" + hi);
        }
      });
    }
    const checkControls = (ctl, where) => Object.keys(ctl).forEach(k => {
      if (!PARAMS[k]) errors.push(where + "." + k + " is not a known parameter");
      else if (!["adjustable", "locked", "hidden"].includes(ctl[k].state)) errors.push(where + "." + k + ".state must be adjustable | locked | hidden");
    });
    const checkGoals = (goals, where) => goals.forEach((g, i) => {
      const w = where + "[" + i + "]";
      if (!metrics[g.metric]) { errors.push(w + ".metric '" + g.metric + "' is unknown"); return; }
      if (!OPS.includes(g.op)) errors.push(w + ".op must be one of " + OPS.join(" "));
      else if (g.op === "between") { if (!Array.isArray(g.target) || g.target.length !== 2 || g.target[0] >= g.target[1]) errors.push(w + ".target must be [low, high] for 'between'"); }
      else if (typeof g.target !== "number") errors.push(w + ".target must be a number");
      if (GAS_METRICS.has(g.metric) && !sc.monitoring) errors.push(w + " uses " + g.metric + " but the scenario has no 'monitoring' block");
    });
    const checkSettings = (set, where) => Object.keys(set).forEach(k => {
      if (!PARAMS[k]) errors.push(where + "." + k + " is not a known parameter");
      else if (mode && !mode.paramKeys.includes(k)) warnings.push(where + "." + k + " is not used by mode " + mode.id);
      else if (PARAMS[k].min != null && !(set[k] >= PARAMS[k].min && set[k] <= PARAMS[k].max)) errors.push(where + "." + k + "=" + set[k] + " is outside " + PARAMS[k].min + "–" + PARAMS[k].max);
      else if (PARAMS[k].select && !PARAMS[k].select.some(([v]) => v === set[k])) errors.push(where + "." + k + " must be one of " + PARAMS[k].select.map(([v]) => v).join(", "));
    });
    if (sc.controls) checkControls(sc.controls, "controls");
    const stageGoalsEverywhere = Array.isArray(sc.stages) && sc.stages.length > 0 && sc.stages.every(st => Array.isArray(st.goals) && st.goals.length);
    if (sc.sandbox) { if (sc.goals != null && !Array.isArray(sc.goals)) errors.push("goals must be an array"); }
    else if (!stageGoalsEverywhere) need(Array.isArray(sc.goals) && sc.goals.length > 0, "goals (non-empty array) is required, unless every stage has its own goals");
    if (sc.goals != null && !Array.isArray(sc.goals)) errors.push("goals must be an array");
    checkGoals(Array.isArray(sc.goals) ? sc.goals : [], "goals");
    /* vitals + stages */
    const checkVitals = (v, where) => {
      Object.keys(v).forEach(k => { if (!VITAL_FIELDS.includes(k)) errors.push(where + "." + k + " is not a known vitals field (" + VITAL_FIELDS.join(", ") + ")"); });
      if (v.rhythm != null && !RHYTHMS[v.rhythm]) errors.push(where + ".rhythm '" + v.rhythm + "' unknown (" + Object.keys(RHYTHMS).join(", ") + ")");
      ["hr", "sbp", "dbp"].forEach(k => { if (v[k] != null && (typeof v[k] !== "number" || v[k] < 0 || v[k] > 400)) errors.push(where + "." + k + " must be a number 0–400"); });
      ["spo2", "etco2"].forEach(k => {
        if (v[k] == null) return;
        if (v[k] === "model") { if (!sc.monitoring) errors.push(where + "." + k + " is 'model' but the scenario has no 'monitoring' block"); }
        else if (typeof v[k] !== "number") errors.push(where + "." + k + " must be a number or \"model\"");
      });
      if (v.sbp != null && v.dbp != null && v.sbp <= v.dbp) errors.push(where + ": sbp must be greater than dbp");
    };
    if (sc.vitals) checkVitals(sc.vitals, "vitals");
    if (sc.stages != null) {
      if (!Array.isArray(sc.stages) || !sc.stages.length) errors.push("stages must be a non-empty array");
      else sc.stages.forEach((st, i) => {
        const w = "stages[" + i + "]";
        Object.keys(st).forEach(k => { if (!["name", "message", "brief", "data", "settings", "controls", "goals", "hints", "teach", "solution", "patient", "vitals", "monitoring", "until"].includes(k)) warnings.push(w + "." + k + " is not a known stage field"); });
        if (st.vitals) checkVitals(st.vitals, w + ".vitals");
        if (st.settings) checkSettings(st.settings, w + ".settings");
        if (st.solution) checkSettings(st.solution, w + ".solution");
        if (st.controls) checkControls(st.controls, w + ".controls");
        if (st.goals != null) { if (!Array.isArray(st.goals)) errors.push(w + ".goals must be an array"); else checkGoals(st.goals, w + ".goals"); }
        if (st.monitoring) {
          if (!sc.monitoring) errors.push(w + ".monitoring needs a scenario-level 'monitoring' block");
          Object.keys(st.monitoring).forEach(k => { if (!(k in MONITORING_DEFAULTS)) errors.push(w + ".monitoring." + k + " is not a known gas-model field"); else if (typeof st.monitoring[k] !== "number") errors.push(w + ".monitoring." + k + " must be a number"); });
        }
        if (st.brief != null && typeof st.brief !== "string") errors.push(w + ".brief must be a string");
        if (st.data != null && !(Array.isArray(st.data) && st.data.every(d => d && typeof d.label === "string" && d.value != null))) errors.push(w + ".data must be an array of {label, value, unit?}");
        if (st.patient) {
          ["compliance", "resistance"].forEach(k => { if (st.patient[k] != null && !(st.patient[k] > 0)) errors.push(w + ".patient." + k + " must be positive"); });
          if (st.patient.effort != null && !(st.patient.effort >= 0 && st.patient.effort <= 40)) errors.push(w + ".patient.effort must be 0–40");
          if (st.patient.spontRate != null && !(st.patient.spontRate >= 2 && st.patient.spontRate <= 120)) errors.push(w + ".patient.spontRate must be 2–120");
          checkNeuralTi(st.patient, st.patient.spontRate != null ? st.patient.spontRate : sc.patient && sc.patient.spontRate, w + ".patient");
        }
        const u = st.until;
        if (u === "instructor") { if (i === sc.stages.length - 1) warnings.push(w + ".until on the last stage is never used"); }
        else if (u) {
          if (u.time != null) { if (!(u.time > 0)) errors.push(w + ".until.time must be > 0 (seconds)"); }
          else if (!metrics[u.metric] || !OPS.includes(u.op)) errors.push(w + ".until needs {time} or {metric, op, target}");
          else if (GAS_METRICS.has(u.metric) && !sc.monitoring) errors.push(w + ".until uses " + u.metric + " but the scenario has no 'monitoring' block");
          if (i === sc.stages.length - 1) warnings.push(w + ".until on the last stage is never used");
        } else if (i < sc.stages.length - 1) warnings.push(w + " has no 'until', so the scenario never leaves it");
      });
    }
    if (!sc.sandbox) {
      const allStages = k => Array.isArray(sc.stages) && sc.stages.length && sc.stages.every(st => st[k] && (k !== "hints" || st.hints.length));
      if ((!Array.isArray(sc.hints) || !sc.hints.length) && !allStages("hints")) warnings.push("no hints");
      if (!sc.teach && !allStages("teach")) warnings.push("no teach text");
      if (!sc.solution && !(sc.stages && sc.stages.some(st => st.solution))) warnings.push("no reference 'solution' (tests cannot confirm the scenario is solvable)");
    }
    return { errors, warnings };
  }

  /** Run a scenario with no UI. settings are applied after load (as a learner would). */
  function runHeadless(scenario, opts) {
    opts = opts || {};
    const sim = new Simulation().load(scenario);
    Object.keys(opts.settings || {}).forEach(k => sim.setParam(k, opts.settings[k]));
    const maxT = opts.maxSeconds || 900;
    while (sim.t < maxT && !sim.completeFired) sim.advance(0.05);
    return { sim, complete: sim.completeFired, t: sim.t, out: sim.out, grade: sim.grade };
  }

  /**
   * Check every stage of a staged scenario the way a team would meet it: enter the stage (stepping forward, so
   * "ventilator as found" settings apply), see whether it is already solved before anyone touches anything, then
   * apply the stage's reference solution (or the scenario's) and run until the stage's goals are met.
   */
  function runStagedHeadless(scenario, opts) {
    opts = opts || {};
    const sim = new Simulation().load(scenario), stages = scenario.stages || [], res = [];
    const maxT = opts.maxSeconds || 600, preT = opts.untouchedSeconds || 90;
    for (let i = 0; i < stages.length; i++) {
      if (i > 0) sim.gotoStage(i);
      const st = stages[i], r = { index: i, name: st.name || "", graded: sim.goals.length > 0 };
      if (r.graded) {
        const probe = new Simulation().load(scenario);
        if (i > 0) probe.gotoStage(i, { fromInitial: true });
        Object.assign(probe.P, sim.P);
        const t0 = probe.t; while (probe.t - t0 < preT && !probe.completeFired) probe.advance(0.05);
        r.solvedUntouched = probe.completeFired;
        const sol = st.solution || (i === 0 ? scenario.solution : null);
        r.hasSolution = !!sol;
        if (sol) Object.keys(sol).forEach(k => sim.setParam(k, sol[k]));
        const t1 = sim.t; while (sim.t - t1 < maxT && !sim.completeFired) sim.advance(0.05);
        r.solved = sim.completeFired; r.seconds = sim.t - t1;
      } else {
        sim.advance(Math.min(30, (st.until && st.until.time) || 10));
      }
      r.settings = { ...sim.P }; r.out = { ...sim.out };
      res.push(r);
    }
    return res;
  }

  return {
    SCHEMA_VERSION, runStagedHeadless, RHYTHMS, PARAMS, PARAM_DEFAULTS, MONITORING_DEFAULTS,
    modes, metrics, scenarios, courses,
    registerMode, registerMetric, registerScenario, registerCourse,
    goalText, goalPass, validateScenario, runHeadless, Simulation
  };
});
