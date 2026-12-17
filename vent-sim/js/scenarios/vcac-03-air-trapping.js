/* Air-trapping and auto-PEEP */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "vcac-03-air-trapping",
  "mode": "VC",
  "title": "Air-trapping and auto-PEEP",
  "difficulty": 3,
  "desc": "A cat is being ventilated at a fast rate. Expiratory flow doesn't look right. Diagnose and correct the problem. The patient's mechanics are NOT given — read the scalars.",
  "objectives": [
    "Recognize incomplete exhalation on the flow scalar",
    "Eliminate auto-PEEP by allowing enough expiratory time"
  ],
  "patient": {
    "label": "Feline · 4.5 kg · mechanics hidden",
    "compliance": 6,
    "resistance": 70,
    "reveal": false
  },
  "initial": {
    "Vt": 60,
    "Ti": 1,
    "RR": 40,
    "PEEP": 3,
    "FiO2": 100,
    "Tp": 0,
    "wave": "square"
  },
  "controls": {
    "RR": {
      "state": "adjustable",
      "min": 10,
      "max": 50
    },
    "Ti": {
      "state": "adjustable"
    },
    "wave": {
      "state": "adjustable"
    },
    "Tp": {
      "state": "adjustable"
    },
    "Vt": {
      "state": "locked"
    },
    "PEEP": {
      "state": "locked"
    },
    "FiO2": {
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
        50,
        70
      ]
    },
    {
      "metric": "autoPEEP",
      "op": "<",
      "target": 1
    },
    {
      "metric": "PIP",
      "op": "<",
      "target": 40
    }
  ],
  "hints": [
    "Look at the flow scalar: does expiratory flow return to zero before the next breath begins?",
    "This patient has a long time constant (τ = R × C). Fast rates leave too little time to exhale.",
    "Lower the respiratory rate to lengthen expiratory time — around 20/min resolves the trapping."
  ],
  "teach": "When expiratory time is short relative to τ = R × C, gas is trapped and alveolar pressure stays above set PEEP (auto-PEEP). The fix is more expiratory time: lower rate or shorter Ti.",
  "solution": {
    "RR": 20
  }
});
