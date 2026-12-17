/* First breath: matching tidal volume */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "vcac-01-first-breath",
  "mode": "VC",
  "title": "First breath: matching tidal volume",
  "difficulty": 1,
  "desc": "A 12 kg dog is anesthetized and apneic. Set an appropriate tidal volume and rate to establish adequate ventilation. Its lung mechanics are shown.",
  "objectives": [
    "Deliver a tidal volume appropriate for body size (~10–15 mL/kg)",
    "Reach an adequate minute ventilation"
  ],
  "patient": {
    "label": "Canine · 12 kg · healthy lungs",
    "compliance": 15,
    "resistance": 10,
    "reveal": true
  },
  "initial": {
    "Vt": 60,
    "Ti": 1,
    "RR": 12,
    "PEEP": 3,
    "FiO2": 40,
    "Tp": 0,
    "wave": "square"
  },
  "controls": {
    "Vt": {
      "state": "adjustable",
      "min": 20,
      "max": 400
    },
    "RR": {
      "state": "adjustable",
      "min": 6,
      "max": 40
    },
    "Ti": {
      "state": "locked"
    },
    "PEEP": {
      "state": "locked"
    },
    "FiO2": {
      "state": "locked"
    },
    "Tp": {
      "state": "hidden"
    },
    "wave": {
      "state": "hidden"
    }
  },
  "display": {
    "showReadouts": true
  },
  "goals": [
    {
      "metric": "exhaledVt",
      "op": "between",
      "target": [
        120,
        180
      ]
    },
    {
      "metric": "MV",
      "op": "between",
      "target": [
        1.5,
        3.5
      ]
    }
  ],
  "hints": [
    "Aim for roughly 10–15 mL/kg — for a 12 kg dog that's about 120–180 mL.",
    "Minute ventilation = tidal volume × rate. If Vt is right but MV is low, raise the rate.",
    "Try Vt ≈ 150 mL at a rate around 15/min."
  ],
  "teach": "Delivered Vt sets alveolar ventilation; Vt × rate = minute ventilation. Everything else in VC/AC builds on getting these two right.",
  "solution": {
    "Vt": 150,
    "RR": 15
  }
});
