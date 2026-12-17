/* Group-teaching template: a staged case released one stage at a time by the instructor.
   Run solo with ?scenario=group-gdv (a "Next stage" button stands in for the instructor),
   or in a live session from instructor.html. The clinical content is a template for faculty to edit. */
VentEngine.registerScenario({
  "schemaVersion": 1,
  "id": "group-gdv",
  "mode": "VC",
  "title": "Group case: GDV laparotomy",
  "difficulty": 3,
  "group": true,
  "desc": "A 30 kg dog is anaesthetized for an exploratory laparotomy for gastric dilatation–volvulus. Your team manages the ventilator through the procedure. Each stage brings new information; adjust the ventilator until the stage's targets are met, then wait for the debrief.",
  "objectives": [
    "Set up volume-controlled ventilation for a large dog",
    "Recognize and manage reduced compliance from abdominal distension",
    "Recognize air trapping when airway resistance rises",
    "Use PEEP and FiO₂ to treat hypoxaemia from atelectasis"
  ],
  "patient": { "label": "Canine · 30 kg · GDV", "compliance": 45, "resistance": 8, "reveal": false, "weightKg": 30 },
  "monitoring": { "shunt": 0.08, "vco2PerKg": 4 },
  "vitals": { "rhythm": "sinus", "hr": 110, "sbp": 110, "dbp": 65, "spo2": "model", "etco2": "model", "coupling": true },
  "initial": { "Vt": 450, "Ti": 1.0, "RR": 6, "PEEP": 0, "FiO2": 100, "Tp": 0, "wave": "square" },
  "controls": {
    "Vt": { "state": "adjustable", "min": 100, "max": 700 },
    "RR": { "state": "adjustable", "min": 4, "max": 40 },
    "Ti": { "state": "adjustable" },
    "PEEP": { "state": "adjustable" },
    "FiO2": { "state": "adjustable" },
    "Tp": { "state": "hidden" }, "wave": { "state": "hidden" }
  },
  "display": { "showReadouts": true },
  "stages": [
    {
      "name": "Connecting the ventilator",
      "until": "instructor",
      "brief": "The patient has been induced and intubated and is connected to the ventilator with the settings left from the previous patient. The abdomen is moderately distended. Set up appropriate volume-controlled ventilation.",
      "data": [
        { "label": "Weight", "value": "30", "unit": "kg" },
        { "label": "Breed", "value": "Great Dane, 5 years" },
        { "label": "PCV / TS", "value": "48 % / 62 g/L" },
        { "label": "Lactate", "value": "4.1", "unit": "mmol/L" }
      ],
      "goals": [
        { "metric": "exhaledVt", "op": "between", "target": [270, 390] },
        { "metric": "etco2", "op": "between", "target": [35, 45] }
      ],
      "hints": [
        "Start from the tidal volume: what range per kilogram is appropriate for this dog?",
        "Once the volume is right, use the respiratory rate to bring EtCO₂ into range."
      ],
      "teach": "Tidal volume is chosen per kilogram first; minute ventilation (and therefore EtCO₂) is then adjusted with the rate.",
      "solution": { "Vt": 330, "RR": 9 }
    },
    {
      "name": "Abdominal distension",
      "until": "instructor",
      "brief": "The surgeon is exteriorizing the stomach, which is now markedly distended and pushing on the diaphragm. The anaesthetist notes that the airway pressures have risen.",
      "patient": { "compliance": 16 },
      "data": [ { "label": "Surgical stage", "value": "Stomach exteriorized, not yet decompressed" } ],
      "goals": [
        { "metric": "Pplat", "op": "<=", "target": 20 },
        { "metric": "exhaledVt", "op": ">=", "target": 210 },
        { "metric": "etco2", "op": "between", "target": [35, 50] }
      ],
      "hints": [
        "Compare PIP and plateau pressure: has resistance or compliance changed?",
        "Lowering the tidal volume lowers the plateau pressure; the rate has to rise to keep CO₂ in check."
      ],
      "teach": "When compliance falls, the same tidal volume needs more pressure. Limit plateau pressure by reducing tidal volume and compensate with rate, accepting a modest rise in CO₂.",
      "solution": { "Vt": 240, "RR": 15, "Ti": 1.0 }
    },
    {
      "name": "Bronchospasm",
      "until": "instructor",
      "brief": "The stomach has been decompressed and repositioned. Shortly afterwards, following an injection, the peak airway pressure climbs and the capnogram loses its plateau.",
      "patient": { "compliance": 40, "resistance": 40 },
      "data": [ { "label": "Auscultation", "value": "Expiratory wheezes bilaterally" } ],
      "goals": [
        { "metric": "autoPEEP", "op": "<", "target": 1 },
        { "metric": "exhaledVt", "op": ">=", "target": 240 },
        { "metric": "etco2", "op": "<=", "target": 55 }
      ],
      "hints": [
        "Look at the expiratory flow: does it return to zero before the next breath?",
        "The lungs empty slowly now. Expiration needs several time constants: lengthen expiratory time with a lower rate or a shorter Ti."
      ],
      "teach": "Raised airway resistance lengthens the time constant, so the lung cannot empty between breaths and gas is trapped (auto-PEEP). Give expiration more time; a higher CO₂ is an acceptable trade-off while the bronchospasm is treated.",
      "solution": { "Vt": 300, "RR": 8, "Ti": 0.8 }
    },
    {
      "name": "Hypoxaemia",
      "brief": "The bronchospasm has resolved after treatment. During closure the SpO₂ starts to fall. An arterial blood gas has been run.",
      "patient": { "resistance": 10 },
      "monitoring": { "shunt": 0.5 },
      "data": [
        { "label": "PaO₂", "value": "68", "unit": "mmHg" },
        { "label": "FiO₂ at sampling", "value": "1.0" },
        { "label": "PaCO₂", "value": "48", "unit": "mmHg" }
      ],
      "goals": [
        { "metric": "spo2", "op": ">=", "target": 95 },
        { "metric": "Pplat", "op": "<=", "target": 22 },
        { "metric": "etco2", "op": "between", "target": [35, 50] }
      ],
      "hints": [
        "With FiO₂ already high, more oxygen alone may not be enough: what is causing the hypoxaemia?",
        "Atelectatic lung can be recruited and held open with PEEP. Watch the plateau pressure as you raise it."
      ],
      "teach": "Shunt from atelectasis responds poorly to oxygen alone; PEEP recruits and holds open collapsed alveoli. Raise PEEP stepwise while watching plateau pressure and blood pressure.",
      "solution": { "PEEP": 6, "Vt": 300, "RR": 12 }
    }
  ]
});
