/* Demo: patient effort and the ventilator trigger. Run with ?scenario=demo-trigger-sensitivity */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "demo-trigger-sensitivity",
  "mode": "VC",
  "title": "Demo: trigger sensitivity",
  "difficulty": 2,
  "desc": "A 20 kg dog is waking up and making inspiratory efforts, but the ventilator is not responding to them. Watch the patient-effort trace and the trigger markers, then adjust the trigger sensitivity so that the ventilator answers the patient's efforts.",
  "objectives": [
    "Recognize missed (ineffective) efforts: effort on the Pmus trace with no breath following it",
    "Set the trigger sensitivity so the patient triggers the breaths"
  ],
  "patient": { "label": "Canine · 20 kg · waking up, effort 5 cmH₂O", "compliance": 30, "resistance": 10, "reveal": true, "weightKg": 20,
               "effort": 5, "spontRate": 18 },
  "initial": { "Vt": 220, "Ti": 1, "RR": 10, "PEEP": 3, "FiO2": 40, "Tp": 0, "wave": "square", "trig": 6 },
  "controls": {
    "trig": { "state": "adjustable", "min": 0.5, "max": 10 },
    "Vt": { "state": "locked" }, "Ti": { "state": "locked" }, "RR": { "state": "locked" }, "PEEP": { "state": "locked" },
    "FiO2": { "state": "hidden" }, "Tp": { "state": "hidden" }, "wave": { "state": "hidden" }
  },
  "display": { "showReadouts": true },
  "goals": [
    { "metric": "assistFrac", "op": ">=", "target": 0.8 },
    { "metric": "ineffective", "op": "<", "target": 1 }
  ],
  "hints": [
    "The trigger sensitivity is the pressure drop the patient must create before the ventilator starts a breath. The patient's effort here peaks at 5 cmH₂O.",
    "If the sensitivity is higher than the effort the patient can generate, the effort is wasted and the backup rate delivers the breaths instead.",
    "Lower the sensitivity to about 2 cmH₂O. Too low would risk the ventilator triggering on noise."
  ],
  "teach": "A patient triggers the ventilator only if their effort exceeds the trigger sensitivity (plus any auto-PEEP). Setting it too insensitive wastes the patient's effort; setting it too sensitive invites false triggering.",
  "solution": { "trig": 2 }
});
