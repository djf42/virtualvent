/* A course is just an ordered list of scenario ids. */
VentEngine.registerCourse({
  id: "vcac-series",
  title: "Ventilation Trainer",
  subtitle: "VC/AC series",
  gated: false,        // TESTING: all scenarios selectable. Set true to unlock sequentially.
  scenarios: [
    "vcac-01-first-breath",
    "vcac-02-pip-vs-plateau",
    "vcac-03-air-trapping",
    "vcac-04-capstone",
    "vcac-05-oxygenation"
  ]
});
