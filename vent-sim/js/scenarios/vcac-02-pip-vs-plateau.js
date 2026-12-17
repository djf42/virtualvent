/* Peak vs. plateau: reading airway resistance */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "vcac-02-pip-vs-plateau",
  "mode": "VC",
  "title": "Peak vs. plateau: reading airway resistance",
  "difficulty": 2,
  "desc": "A large dog has a high peak airway pressure alarm. Tidal volume and rate are fixed by protocol. Reduce the peak pressure while keeping the plateau (alveolar) pressure in a safe range.",
  "objectives": [
    "Distinguish peak (PIP) from plateau pressure",
    "Lower PIP by reducing inspiratory flow, without changing Vt"
  ],
  "patient": {
    "label": "Canine · 25 kg · high airway resistance",
    "compliance": 20,
    "resistance": 40,
    "reveal": true
  },
  "initial": {
    "Vt": 300,
    "Ti": 0.7,
    "RR": 15,
    "PEEP": 5,
    "FiO2": 40,
    "Tp": 0,
    "wave": "square"
  },
  "controls": {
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
    "RR": {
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
        285,
        315
      ]
    },
    {
      "metric": "Pplat",
      "op": "between",
      "target": [
        15,
        22
      ]
    },
    {
      "metric": "PIP",
      "op": "<",
      "target": 32
    }
  ],
  "hints": [
    "Add an inspiratory pause (Tp) — the pressure drop from peak to the flat plateau is the resistive load.",
    "Plateau depends on Vt and compliance (fixed here); PIP adds the resistive term R × flow. Lower the flow to lower PIP.",
    "Lengthen inspiratory time to ~1.3–1.4 s, or switch to a descending ramp, to slow peak flow."
  ],
  "teach": "PIP − plateau = flow × resistance. A high PIP with a normal plateau points to airway resistance, not stiff lungs — you fix it by slowing flow, not by dropping Vt.",
  "solution": {
    "Ti": 1.35
  }
});
