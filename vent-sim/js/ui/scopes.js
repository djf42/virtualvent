/* Scrolling-sweep waveform scope (canvas). Pure rendering: knows nothing about the engine. */
(function () {
  "use strict";
  const DEFAULT_WIN = 8;   // seconds across the screen (= 200 mm at 25 mm/s)

  class Scope {
    constructor(canvas, opts) {
      this.cv = canvas; this.ctx = canvas.getContext("2d");
      this.min = opts.min; this.max = opts.max; this.color = opts.color;
      this.W = canvas.width; this.H = canvas.height;
      this.win = opts.win || DEFAULT_WIN;
      this.lastX = 0; this.lastY = null;
      this.reset();
    }
    yFor(val) { return this.H - ((val - this.min) / (this.max - this.min)) * this.H; }
    drawGrid(x0, x1) {
      const { ctx, H, W } = this;
      ctx.save(); ctx.beginPath(); ctx.rect(x0, 0, x1 - x0, H); ctx.clip();
      ctx.fillStyle = "#000"; ctx.fillRect(x0, 0, x1 - x0, H);
      ctx.strokeStyle = "#161c24"; ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) { const y = H * i / 4; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); }
      const pps = W / this.win, step = this.win / 8;
      for (let s = 0; s <= 8; s++) { const x = s * step * pps; if (x >= x0 - 1 && x <= x1 + 1) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); } }
      const yz = this.yFor(0); ctx.strokeStyle = "#33404f"; ctx.setLineDash([4, 4]);
      ctx.beginPath(); ctx.moveTo(x0, yz); ctx.lineTo(x1, yz); ctx.stroke(); ctx.setLineDash([]);
      ctx.restore();
    }
    push(t, val) {
      const pps = this.W / this.win, x = (t % this.win) * pps, y = Math.max(0, Math.min(this.H, this.yFor(val)));
      this.drawGrid(x, Math.min(this.W, x + Math.max(6, pps * 0.12)));
      if (this.lastY != null && x >= this.lastX) {
        this.ctx.strokeStyle = this.color; this.ctx.lineWidth = 2; this.ctx.lineJoin = "round";
        this.ctx.beginPath(); this.ctx.moveTo(this.lastX, this.lastY); this.ctx.lineTo(x, y); this.ctx.stroke();
      }
      this.lastX = x; this.lastY = y;
    }
    /** Vertical dashed event marker at the sweep position for time t, with a short tag. */
    mark(t, color, tag) {
      const x = (t % this.win) * (this.W / this.win), c = this.ctx;
      c.save(); c.strokeStyle = color; c.fillStyle = color; c.lineWidth = 1.5; c.setLineDash([3, 3]);
      c.beginPath(); c.moveTo(x, 0); c.lineTo(x, this.H); c.stroke(); c.setLineDash([]);
      c.font = "bold 10px sans-serif"; if (tag) c.fillText(tag, Math.min(x + 2, this.W - 16), 11);
      c.restore();
    }
    setWindow(win) { this.win = win; this.reset(); }
    reset() { this.lastY = null; this.drawGrid(0, this.W); }
  }

  window.VentScope = Scope;
})();
