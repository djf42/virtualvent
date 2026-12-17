/* Sandbox: everything unlocked, no goals. For testing, exploring and demonstrating.
   Run with ?scenario=sandbox. The "Sandbox" panel adds live patient / gas-model / monitor controls. */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "sandbox",
  "mode": "VC",
  "sandbox": true,
  "title": "Sandbox",
  "difficulty": 1,
  "desc": "Free play. Every ventilator control is unlocked and there are no goals. Use the Sandbox panel to change the patient's lung mechanics, shunt, weight and inspiratory effort (set Effort above 0 to let the patient trigger breaths), and to set the monitor's rhythm, heart rate, blood pressure, SpO₂ and EtCO₂ while the simulation runs. Reset restores the starting values.",
  "objectives": [],
  "patient": { "label": "Canine · 20 kg · healthy lungs", "compliance": 30, "resistance": 10, "reveal": true, "weightKg": 20 },
  "initial": { "Vt": 220, "Ti": 1, "RR": 14, "PEEP": 3, "FiO2": 40, "Tp": 0, "wave": "square", "trig": 2 },
  "controls": {
    "Vt":   { "state": "adjustable", "min": 20, "max": 800 },
    "Ti":   { "state": "adjustable", "min": 0.3, "max": 3 },
    "RR":   { "state": "adjustable", "min": 6, "max": 60 },
    "PEEP": { "state": "adjustable", "min": 0, "max": 20 },
    "FiO2": { "state": "adjustable", "min": 21, "max": 100 },
    "Tp":   { "state": "adjustable", "min": 0, "max": 0.5 },
    "wave": { "state": "adjustable" },
    "trig": { "state": "adjustable", "min": 0.5, "max": 10 }
  },
  "display": { "showReadouts": true },
  "monitoring": { "shunt": 0.1 },
  "vitals": { "hr": 90, "rhythm": "sinus", "sbp": 120, "dbp": 75, "coupling": true },
  "goals": []
});
