/* =========================================================================
   VentWaveforms — synthetic monitor waveforms (ECG, pleth, capnogram).
   Pure and DOM-free (browser: window.VentWaveforms, Node: require).
   Display-only: these never feed back into the physiology.

   Each generator is stateful; call next(dt, ...) once per sample.
     EcgGenerator.next(dt, hr, rhythm)  -> millivolts (R wave ≈ 1.0)
        also sets .beat = true on the sample where an R wave fires
     PlethGenerator.next(dt, beat, amp) -> 0..~1.2 (0 when amp = 0)
     CapnoGenerator.next(dt, st)        -> mmHg
   ========================================================================= */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.VentWaveforms = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const gauss = (x, c, s) => Math.exp(-0.5 * ((x - c) / s) * ((x - c) / s));
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

  /* ---------- ECG (lead II-like) ---------- */
  class EcgGenerator {
    constructor() {
      this.tBeat = 0;            // time into current beat (s)
      this.period = 0.7;         // current beat interval (s)
      this.rFired = false;
      this.debt = 0;
      this.phaseT = 0;           // free-running time for fibrillatory rhythms
      this.vf = [{ f: 4.3, p: 0 }, { f: 6.1, p: 1.3 }, { f: 7.7, p: 2.1 }];
      this.beat = false;
    }
    _nextPeriod(hr, rhythm) {
      const base = 60 / Math.max(20, hr);
      if (rhythm === "afib") {                       // irregularly irregular, but the mean rate tracks hr:
        const p = Math.max(0.18, Math.min(base * 1.6, base * (0.55 + 0.9 * Math.random()) + 0.7 * this.debt));
        this.debt += base - p;                         // time "owed" to the programmed rate, paid back next beat
        return p;
      }
      this.debt = 0;
      return base;
    }
    next(dt, hr, rhythm) {
      this.beat = false; this.phaseT += dt;
      if (rhythm === "asystole") return 0.01 * Math.sin(this.phaseT * 3.1);
      if (rhythm === "vfib") {
        let v = 0; const env = 0.55 + 0.35 * Math.sin(this.phaseT * 0.9);
        for (const c of this.vf) v += Math.sin(2 * Math.PI * c.f * this.phaseT + c.p + 0.6 * Math.sin(this.phaseT * 0.7));
        return env * v / 2.2;
      }
      if (rhythm === "vtach") {                                   // wide, sine-like complexes, no P wave
        const T = 60 / Math.max(60, hr), ph = (this.tBeat / T) * 2 * Math.PI;
        this.tBeat += dt;
        if (this.tBeat >= T) { this.tBeat -= T; }
        if (!this.rFired && this.tBeat > T * 0.25) { this.rFired = true; this.beat = true; }
        if (this.tBeat < T * 0.25) this.rFired = false;
        return 0.85 * Math.sin(ph) + 0.25 * Math.sin(2 * ph + 0.5);
      }
      /* sinus / atrial fibrillation: P-QRS-T built from gaussians; timings scale with beat length */
      this.tBeat += dt;
      if (this.tBeat >= this.period) { this.tBeat -= this.period; this.period = this._nextPeriod(hr, rhythm); this.rFired = false; }
      const k = clamp(Math.sqrt(this.period / 0.8), 0.45, 1.15), x = this.tBeat;
      const rT = 0.19 * k;
      if (!this.rFired && x >= rT) { this.rFired = true; this.beat = true; }
      let v = 0;
      if (rhythm !== "afib") v += 0.13 * gauss(x, 0.08 * k, 0.025 * k);                  // P
      v += -0.12 * gauss(x, 0.172 * k, 0.008 * k) + 1.0 * gauss(x, rT, 0.011 * k)       // Q R
        + -0.25 * gauss(x, 0.215 * k, 0.010 * k);                                         // S
      v += 0.30 * gauss(x, Math.min(0.40 * k, 0.5 * this.period), 0.055 * k);            // T
      if (rhythm === "afib") v += 0.04 * Math.sin(this.phaseT * 2 * Math.PI * 7.1) + 0.03 * Math.sin(this.phaseT * 2 * Math.PI * 11.3 + 1);
      return v;
    }
  }

  /* ---------- Pleth (SpO2 pulse waveform) ---------- */
  class PlethGenerator {
    constructor() { this.pulses = []; this.t = 0; }
    next(dt, beat, amp) {
      this.t += dt;
      if (beat) this.pulses.push(this.t + 0.16);                // pulse arrives shortly after the R wave
      while (this.pulses.length && this.t - this.pulses[0] > 0.9) this.pulses.shift();
      if (!(amp > 0)) return 0;
      let v = 0;
      for (const t0 of this.pulses) {
        const x = this.t - t0; if (x < 0) continue;
        v += gauss(x, 0.11, 0.055) + 0.28 * gauss(x, 0.30, 0.07);   // systolic peak + dicrotic bump
      }
      return Math.min(1.3, 0.08 + 0.55 * amp * v);
    }
  }

  /* ---------- Capnogram ----------
     st = { inspiring:boolean, tExp:s since expiration began, Te:expiratory time, etco2:mmHg }
     Phase 0 (inspiration) ≈ 0; phase I (dead space) delay; phase II rise; phase III plateau with a
     slight upslope that ends at EtCO2. */
  class CapnoGenerator {
    constructor() { this.v = 0; }
    next(dt, st) {
      const et = Math.max(0, st.etco2 || 0);
      let target = 0;
      if (!st.inspiring && st.tExp > 0.10) target = et * (0.90 + 0.10 * clamp(st.tExp / Math.max(0.3, st.Te), 0, 1));
      const tau = target > this.v ? 0.09 : 0.035;
      this.v += (target - this.v) * (1 - Math.exp(-dt / tau));
      return this.v;
    }
  }

  return { EcgGenerator, PlethGenerator, CapnoGenerator };
});
