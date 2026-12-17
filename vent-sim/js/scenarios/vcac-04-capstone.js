/* Capstone: lung-protective settings by waveform */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "vcac-04-capstone",
  "mode": "VC",
  "title": "Capstone: lung-protective settings by waveform",
  "difficulty": 4,
  "desc": "A cat has developed stiff lungs (pulmonary edema). Current settings are harming the lungs. Establish safe, lung-protective ventilation. Mechanics AND numeric readouts are hidden — you must judge everything from the scalars.",
  "objectives": [
    "Recognize dangerously high driving pressure from the pressure scalar",
    "Establish a protective tidal volume while maintaining minute ventilation"
  ],
  "patient": {
    "label": "Feline · 5 kg · stiff lungs · everything hidden",
    "compliance": 5,
    "resistance": 15,
    "reveal": false
  },
  "initial": {
    "Vt": 300,
    "Ti": 1,
    "RR": 15,
    "PEEP": 5,
    "FiO2": 100,
    "Tp": 0,
    "wave": "square"
  },
  "controls": {
    "Vt": {
      "state": "adjustable"
    },
    "Ti": {
      "state": "adjustable"
    },
    "RR": {
      "state": "adjustable"
    },
    "PEEP": {
      "state": "adjustable"
    },
    "Tp": {
      "state": "adjustable"
    },
    "wave": {
      "state": "adjustable"
    },
    "FiO2": {
      "state": "hidden"
    }
  },
  "display": {
    "showReadouts": false
  },
  "goals": [
    {
      "metric": "exhaledVt",
      "op": "between",
      "target": [
        45,
        75
      ]
    },
    {
      "metric": "Pplat",
      "op": "<",
      "target": 20
    },
    {
      "metric": "PIP",
      "op": "<",
      "target": 30
    },
    {
      "metric": "autoPEEP",
      "op": "<",
      "target": 1
    },
    {
      "metric": "MV",
      "op": ">=",
      "target": 1.2
    }
  ],
  "hints": [
    "The pressure scalar is climbing very high each breath — the driving pressure is excessive for these stiff lungs.",
    "Stiff lungs (low compliance) need a SMALL tidal volume. Bring Vt down substantially.",
    "A smaller Vt lowers minute ventilation — restore it by raising the rate. Try Vt ≈ 60 mL at ~28/min."
  ],
  "teach": "With low compliance, a normal Vt produces a dangerous plateau pressure. Protective ventilation means small Vt (watch the plateau) and a higher rate to keep minute ventilation adequate.",
  "solution": {
    "Vt": 60,
    "RR": 28
  }
});
