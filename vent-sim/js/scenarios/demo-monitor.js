/* Demo: patient monitor and stages. Not part of the VC/AC course; run with ?scenario=demo-monitor-stages or ?course=demos */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "demo-monitor-stages",
  "mode": "VC",
  "title": "Demo: monitor and staged events",
  "difficulty": 1,
  "desc": "A 20 kg dog under anesthesia. Fix the ventilation while the patient monitor runs through a programmed sequence of rhythms: atrial fibrillation, perfused VT, pulseless VT, and return of circulation.",
  "objectives": [
    "Read ECG rhythm, pleth, capnogram, SpO₂ and blood pressure together",
    "Recognize that loss of pulse silences the pleth and BP while EtCO₂ falls"
  ],
  "patient": { "label": "Canine · 20 kg · healthy lungs", "compliance": 30, "resistance": 10, "reveal": true, "weightKg": 20 },
  "initial": { "Vt": 120, "Ti": 1, "RR": 14, "PEEP": 3, "FiO2": 40, "Tp": 0, "wave": "square" },
  "controls": {
    "Vt": { "state": "adjustable", "min": 50, "max": 400 }, "RR": { "state": "adjustable", "min": 6, "max": 30 },
    "Ti": { "state": "locked" }, "PEEP": { "state": "locked" }, "FiO2": { "state": "locked" },
    "Tp": { "state": "hidden" }, "wave": { "state": "hidden" }
  },
  "display": { "showReadouts": true },
  "monitoring": { "shunt": 0.1 },
  "vitals": { "hr": 90, "rhythm": "sinus", "sbp": 120, "dbp": 75, "coupling": true },
  "stages": [
    { "name": "Baseline", "message": "Sinus rhythm, normal pressures. EtCO₂ is high because ventilation is inadequate.",
      "until": { "time": 15 } },
    { "name": "Atrial fibrillation", "message": "Irregularly irregular rhythm with no P waves. A pulse is still present.",
      "vitals": { "rhythm": "afib", "hr": 150, "sbp": 105, "dbp": 60 }, "until": { "time": 20 } },
    { "name": "Ventricular tachycardia, perfused", "message": "Wide complexes, fast rate, falling blood pressure.",
      "vitals": { "rhythm": "vtach", "hr": 200, "sbp": 85, "dbp": 45 }, "until": { "time": 15 } },
    { "name": "Pulseless VT", "message": "No pulse: the pleth goes flat, BP and SpO₂ cannot be read, and EtCO₂ falls.",
      "vitals": { "perfusing": false, "etco2": 12 }, "until": { "time": 12 } },
    { "name": "Return of circulation", "message": "Sinus rhythm is back. Airway resistance has risen — watch the peak pressure.",
      "vitals": { "rhythm": "sinus", "perfusing": true, "hr": 120, "sbp": 100, "dbp": 60, "etco2": "model" },
      "patient": { "resistance": 40 } }
  ],
  "goals": [ { "metric": "exhaledVt", "op": "between", "target": [180, 260] } ],
  "hints": [
    "A 20 kg dog needs roughly 10–13 mL/kg, so about 200–260 mL.",
    "Raising the tidal volume also brings the EtCO₂ back down on the capnogram."
  ],
  "teach": "A monitor tells you whether a rhythm is perfusing. ECG shows electrical activity; the pleth, BP and EtCO₂ show whether blood is actually moving.",
  "solution": { "Vt": 220 }
});
