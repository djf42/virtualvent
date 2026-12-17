# Ventilation Trainer — consolidated engine

One headless engine, scenarios as data, a thin UI on top.

```
index.html              page shell (open directly in a browser; no server needed)
css/trainer.css
js/engine.js            physics + gas exchange + vitals + stages + grading + registries (no DOM)
js/waveforms.js         ECG / pleth / capnogram generators (no DOM)
js/scenarios/*.js       one file per scenario  -> VentEngine.registerScenario({...})
js/courses/*.js         ordered lists of scenario ids
js/ui/scopes.js         waveform canvas
js/ui/monitor.js        patient monitor panel (strips + numerics)
js/ui/app.js            wires engine to page, URL routing
tests/run.js            node tests/run.js
tools/bundle.js         node tools/bundle.js -> dist/ventilation-trainer-standalone.html
```

## Running

- Whole course:      `index.html`
- One scenario:      `index.html?scenario=vcac-03-air-trapping`
- Sequential unlock: `index.html?gated=1`
- Sandbox:           `index.html?scenario=sandbox` (also the "Sandbox →" link in the course bar)
- Scenario lab:      `index.html?dev=1` (paste scenario JSON, validate, run)
- Console:           `window.ventSim` is the live Simulation

## Adding a scenario

1. Copy any file in `js/scenarios/`, change the `id`, edit.
2. Add a `<script src>` line for it in `index.html` (and its id to a course file if wanted).
3. `node tests/run.js` checks it is valid, **not already solved** at its initial settings,
   and **solved by its `solution`** settings. Give every scenario a `solution`.

Scenario fields: `id, mode, title, difficulty (1-4), desc, objectives[], patient{label,
compliance, resistance, reveal, weightKg}, initial{Vt,Ti,RR,PEEP,FiO2,Tp,wave},
controls{<param>:{state:"adjustable|locked|hidden",min,max}}, display{showReadouts},
monitoring{...} (turns on EtCO2/SpO2; any subset of MONITORING_DEFAULTS), goals[{metric,op,target}],
hints[], teach, solution{}`.

Metrics: deliveredVt, exhaledVt, PIP, Pplat, Pmean, autoPEEP, totalPEEP, drivingP, MV, etco2, spo2.
Ops: `<  <=  >  >=  between` (target `[lo, hi]`).

## Sandbox

`?scenario=sandbox` is free play: all ventilator controls unlocked, no goals, readouts and monitor on.
A **Sandbox** panel changes things live: compliance, resistance, weight and shunt; rhythm, HR, SBP, DBP,
HR/BP coupling and "No pulse (PEA)"; and optional forced SpO₂ / EtCO₂ values in place of the model.
Reset restores the starting values. Any scenario can be a sandbox by adding `sandbox: true` (goals then
become optional). The same changes are available to code as `sim.setPatient({compliance, resistance,
weightKg})`, `sim.setVitals({...})` and `sim.setMonitoring({shunt, ...})`.

## Patient monitor

Add a `vitals` block to a scenario and the monitor appears: ECG, pleth, capnogram, HR, SpO₂,
EtCO₂ (+ RR) and BP/MAP. Without `vitals` the scenario behaves as before.

```js
vitals: {
  hr: 150, rhythm: "sinus", sbp: 105, dbp: 65,   // programmed values
  coupling: true,        // optional: let the patient model act on them (see below)
  // spo2, etco2: "model" (from the gas-exchange layer) or a number.
  //   Default is "model" when the scenario has a `monitoring` block, else 98 / 38.
  // perfusing: false     // electrical activity without a pulse (PEA)
  // alarms: { hr:[40,220], spo2:[90,100], etco2:[25,60], map:[60,200] }   // any subset
}
```

- **Rhythms:** `sinus, afib, vtach, vfib, asystole`. vfib and asystole (or `perfusing:false`) mean no
  pulse: BP and SpO₂ read `--`, the pleth goes flat, "NO PULSE" shows. HR reads 0 in asystole, `--` in vfib.
- **Where values come from:** SpO₂ and EtCO₂ come from the patient model (or are forced with a number).
  HR and BP are programmed baselines. With `coupling:true` the model adds: HR +1.5 /min per % SpO₂ below 92;
  BP −1.0 mmHg per cmH₂O of mean airway pressure above 8. Override any of `hypoxSlope, hypoxBelow, mapSlope,
  mapAbove, tauHemo` by passing an object instead of `true`. HR/BP approach their targets with a 6 s lag.
- **Sweep speeds:** ECG and pleth sweep at 25 mm/s (8 s across). The capnogram sweeps slower, as on
  multiparameter monitors: 12.5 mm/s by default (16 s across) with a click-to-toggle 6.25 mm/s (32 s across).
- **Goals on vitals:** metrics `hr, sbp, dbp, map` are available alongside the existing ones.

### Stages

`stages` is an ordered list of phases. Stage 1 starts when the scenario loads.

```js
stages: [
  { name: "Baseline", message: "Shown in the stage bar", until: { time: 15 } },   // seconds in this stage
  { name: "AF", vitals: { rhythm: "afib", hr: 150 }, until: { metric: "PIP", op: ">", target: 25 } },
  { name: "Arrest", vitals: { perfusing: false, etco2: 12 }, patient: { resistance: 40 } }   // last stage: no until
]
```

Each stage may carry `vitals` (merged into the running vitals, so unspecified fields carry over),
`patient` (`compliance` / `resistance` overrides), and `message`. `until` is `{time}` or a goal-style
`{metric, op, target}` checked at each breath. Reset returns to stage 1 with the original mechanics.
The demo is `index.html?scenario=demo-monitor-stages`.

## Patient effort and triggering

A scenario (or stage) can give the patient spontaneous inspiratory effort:

```js
patient: { effort: 5, spontRate: 18, neuralTi: 0.9 }
// peak Pmus (cmH2O, 0-40), rate (2-120 /min), neural inspiratory time = effort duration (0.2-3 s)
```

- The ventilator's **Trigger sens.** (`trig`, cmH2O, 0.5-10) is a normal parameter; it is hidden unless a
  scenario names it. A breath is patient-triggered when `Pmus - V/C >= trig`, so auto-PEEP raises the
  effective threshold. A backup time trigger delivers a mandatory breath otherwise.
- With `effort: 0` (the default) behaviour is identical to the passive model.
- Effort shape: Pmus rises as a quarter sine over `neuralTi` to its peak at the end of neural
  inspiration, then relaxes (tau 0.12 s, gone 0.4 s later). The whole effort is capped at 80 % of the
  effort cycle, and live or stage changes take effect at the next effort.
- Metrics for goals: `rateTotal`, `assistFrac` (patient-triggered fraction of last 6 breaths),
  `ineffective` (missed efforts, rolling 30 s), `doubleTrig` (rolling 30 s), `neuralTi`,
  `cycleDelay` = end of the vent's inspiration − end of the patient's neural inspiration, including
  trigger delay (negative = premature cycling, positive = delayed cycling), and `inspPawMin`
  (lowest airway pressure in inspiration; below PEEP = flow starvation).
- Stacked breaths: the first breath of a double-triggered pair is not shown in the readouts (the second
  breath reports the combined exhaled volume). MV is exhaled volume over the last 4 breaths ÷ their time.
- The pressure and volume scopes grow if a trace would clip, and return to normal on any setting change.
- UI: a Pmus scope with trigger/cycle markers, plus five readouts (total rate, % patient-triggered,
  missed, double triggers, neural / vent Ti; the last flags a mismatch of more than 0.3 s). They only appear when the scenario involves effort.
- Demo: `index.html?scenario=demo-trigger-sensitivity` (trigger set too insensitive; make it responsive).
  `index.html?scenario=demo-neural-ti` (strong effort, short small breath → double triggering; lengthen Ti
  and raise Vt; solution Vt 200, Ti 1.1).
  The sandbox has Effort, Patient-rate and Neural Ti sliders.
- Not yet modelled: flow trigger, PC/AC and PS modes, variable effort.
- Model details: Physiologic_Model_Reference.docx, Section 2.10.

## Group sessions and staged cases

Small-group teaching: the instructor opens `instructor.html` and shows a QR code. Each team joins on its own
device and works its own ventilator, and the instructor releases one stage of the case at a time, freezes
teams for the debrief, and compares all teams side by side. Firebase relays stage releases and team status;
the physiology runs on each device. Setup (Firebase, about 15 minutes), classroom use, and the staged-case
format are in **docs/GROUP-SESSIONS.md**. Without Firebase it runs in local test mode (tabs of one browser).

- Staged case template: `index.html?scenario=group-gdv` (solo, with a Continue button between stages)
- Stage fields: `name`, `until: "instructor"`, `brief`, `data`, `patient`, `monitoring`, `vitals`,
  `settings` (ventilator as found), `controls`, `goals`, `hints`, `teach`, `solution`
- Engine: `sim.gotoStage(i)`, `sim.advanceStage()`, `sim.goals`, `sim.controls`, `VentEngine.runStagedHeadless(sc)`
- On phones the learner page has Ventilator / Monitor / Case tabs.

## Extending the engine

- **New mode** (PC/AC, SIMV, PS): `VentEngine.registerMode({id, label, paramKeys, inspiratoryFlow(sim,tInsp,T), peakInspFlow})`.
  Timing, expiration, measurements, gas exchange and grading are shared. A mode that needs new
  controls adds them to `VentEngine.PARAMS`.
- **New metric**: `VentEngine.registerMetric(key, {label, unit, get:(out,P)=>number})`.

## Changes from the original single-file trainer

- `exhaledVt` is now the true exhaled volume (peak volume minus end-expiratory volume of the same
  breath). The old value, peak minus the *previous* end-expiratory volume, is `deliveredVt`.
  They agree at steady state and diverge while gas is being trapped. MV and the CO2 model use
  exhaled volume.
- The flow scope now autoscales (it clipped for large dogs with short Ti).
- Added the `drivingP` metric, scenario validation, headless runner and tests.
- Reset now also restarts the clock and grading.
- `FREE_NAV` became `gated` on the course (still false = all scenarios selectable).
