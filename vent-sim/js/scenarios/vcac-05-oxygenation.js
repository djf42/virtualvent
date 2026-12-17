/* Advanced: oxygenation & ventilation targets */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "vcac-05-oxygenation",
  "mode": "VC",
  "title": "Advanced: oxygenation & ventilation targets",
  "difficulty": 4,
  "desc": "A cat with pulmonary edema is hypoxemic. Establish lung-protective ventilation that also corrects the CO₂ and the oxygen saturation. Watch the EtCO₂ and SpO₂ monitors — they respond over several seconds, not instantly. Mechanics are hidden.",
  "objectives": [
    "Balance a protective tidal volume against CO₂ clearance",
    "Use PEEP to recruit lung and correct hypoxemia, not just FiO₂"
  ],
  "patient": {
    "label": "Feline · 5 kg · pulmonary edema · mechanics hidden",
    "compliance": 6,
    "resistance": 25,
    "reveal": false,
    "weightKg": 5
  },
  "initial": {
    "Vt": 120,
    "Ti": 1,
    "RR": 12,
    "PEEP": 2,
    "FiO2": 40,
    "Tp": 0,
    "wave": "square"
  },
  "controls": {
    "Vt": {
      "state": "adjustable",
      "min": 20,
      "max": 200
    },
    "RR": {
      "state": "adjustable",
      "min": 8,
      "max": 50
    },
    "PEEP": {
      "state": "adjustable",
      "min": 0,
      "max": 18
    },
    "FiO2": {
      "state": "adjustable"
    },
    "Ti": {
      "state": "adjustable"
    },
    "Tp": {
      "state": "adjustable"
    },
    "wave": {
      "state": "adjustable"
    }
  },
  "display": {
    "showReadouts": true
  },
  "monitoring": {
    "vco2PerKg": 6,
    "dsPerKg": 2,
    "apparatusMl": 4,
    "aEt": 3,
    "tauCO2": 35,
    "shunt": 0.5,
    "hb": 12,
    "optPEEP": 10,
    "maxRec": 0.6,
    "overPEEP": 16,
    "coPerKg": 160,
    "tauO2": 12
  },
  "vitals": {
    "hr": 150,
    "rhythm": "sinus",
    "sbp": 105,
    "dbp": 65,
    "coupling": true
  },
  "goals": [
    {
      "metric": "exhaledVt",
      "op": "between",
      "target": [
        30,
        60
      ]
    },
    {
      "metric": "Pplat",
      "op": "<",
      "target": 20
    },
    {
      "metric": "autoPEEP",
      "op": "<",
      "target": 1
    },
    {
      "metric": "etco2",
      "op": "between",
      "target": [
        35,
        50
      ]
    },
    {
      "metric": "spo2",
      "op": ">=",
      "target": 95
    }
  ],
  "hints": [
    "Two separate problems: the tidal volume is too large for these stiff lungs (high plateau, and it blows off too much CO₂), and the patient is hypoxemic.",
    "Fix ventilation first — a small Vt (~45 mL) protects the lung; raise the rate to bring EtCO₂ back into range.",
    "For the SpO₂: raising FiO₂ helps only partially, because this is shunt. Add PEEP (~10) to recruit lung — but keep an eye on the plateau staying under 20."
  ],
  "teach": "Oxygenation and ventilation are separate problems. CO₂ is governed by alveolar ventilation — (Vt − dead space) × rate — while hypoxemia from shunt responds to PEEP recruitment far more than to FiO₂, all while plateau pressure must stay protective.",
  "solution": {
    "Vt": 45,
    "RR": 20,
    "PEEP": 10,
    "FiO2": 50
  }
});
