/* Demo: neural inspiratory time and cycle asynchrony. Run with ?scenario=demo-neural-ti */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "demo-neural-ti",
  "mode": "VC",
  "title": "Demo: neural Ti and cycling",
  "difficulty": 3,
  "desc": "A 20 kg dog is breathing strongly and slowly, with long inspiratory efforts (8 cmH₂O, neural Ti 1.4 s). The ventilator delivers a small, short breath (150 mL over 0.6 s). The patient is still inhaling when it ends, so the patient triggers a second breath on top of the first. Watch the patient-effort trace against the trigger and cycle markers, then adjust the breath so it matches what the patient wants.",
  "objectives": [
    "Recognize premature cycling and double triggering: one patient effort, two ventilator breaths",
    "Compare the patient's neural inspiratory time with the ventilator's inspiratory time",
    "Set the inspiratory time so that the ventilator cycles close to the end of the patient's effort (allowing for the trigger delay)",
    "Give enough volume that the longer, slower breath does not starve the patient of flow"
  ],
  "patient": { "label": "Canine · 20 kg · strong, slow efforts (8 cmH₂O, neural Ti 1.4 s)", "compliance": 30, "resistance": 10, "reveal": true, "weightKg": 20,
               "effort": 8, "spontRate": 15, "neuralTi": 1.4 },
  "initial": { "Vt": 150, "Ti": 0.6, "RR": 10, "PEEP": 3, "FiO2": 40, "Tp": 0, "wave": "square", "trig": 2 },
  "controls": {
    "Ti": { "state": "adjustable", "min": 0.4, "max": 2.5 },
    "Vt": { "state": "adjustable", "min": 150, "max": 300 }, "RR": { "state": "locked" }, "PEEP": { "state": "locked" }, "trig": { "state": "locked" },
    "FiO2": { "state": "hidden" }, "Tp": { "state": "hidden" }, "wave": { "state": "hidden" }
  },
  "display": { "showReadouts": true },
  "goals": [
    { "metric": "doubleTrig", "op": "<", "target": 1 },
    { "metric": "cycleDelay", "op": "between", "target": [-0.3, 0.3] },
    { "metric": "inspPawMin", "op": ">=", "target": 1.5 }
  ],
  "hints": [
    "Look at the first breath of each pair: airway pressure barely rises, because the patient's effort grows as fast as the ventilator inflates the lung. When the breath ends, the patient is still pulling and triggers a second breath.",
    "The second breath is delivered before the first has been exhaled, so its peak pressure is much higher and the exhaled volume is about twice the set Vt: breath stacking.",
    "Lengthen Ti. The breath starts about 0.3 s after the patient's effort does (trigger delay), so the ventilator ends at the right moment with a Ti somewhat shorter than the neural Ti. The cycle-delay readout measures from the end of the patient's effort.",
    "With the same small volume, a longer breath means slower flow and the patient becomes flow-starved (airway pressure falls below PEEP). Increase Vt to about 10 mL/kg as well."
  ],
  "teach": "Cycle synchrony matters as much as trigger synchrony. In volume control with a pressure trigger, a double trigger means the patient's effort grew during the first breath by at least that breath's elastic pressure, so the first breath looks flat or scooped and the second is stacked on top of it. When the ventilator's inspiratory time is shorter than the patient's neural inspiratory time (premature cycling), the patient is still inhaling at the end of the breath and may double trigger, stacking a second breath on top of the first before it has been exhaled. When it is much longer (delayed cycling), the patient has finished inhaling while the ventilator keeps inflating, and may fight the ventilator. Aim to end the breath close to the end of the patient's effort. In volume control, a longer Ti at the same volume means slower flow, so a patient with a strong drive can become flow-starved; the volume (or flow) has to rise as well. Even when the timing matches, a patient with a strong drive does much of the work of each volume-controlled breath, so airway pressure stays close to PEEP; pressure-targeted modes and treating the cause of the high drive are the other options.",
  "solution": { "Ti": 1.1, "Vt": 200 }
});
