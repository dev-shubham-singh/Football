// Optional on-screen performance panel (Settings → Performance panel). Measured values only.
export class PerfPanel {
  constructor() { this.el = null; this.reset(); }
  reset() { this.t = 0; this.n = 0; this.sim = 0; this.draw = 0; this.worst = 0; this.long = 0; }
  frame(on, dt, view, m, simMs, drawMs) {
    if (!on) { if (this.el) this.el.hidden = true; return; }
    if (!this.el) {
      this.el = document.createElement('pre');
      this.el.id = 'perf';
      this.el.style.cssText = 'position:fixed;left:6px;top:64px;z-index:20;margin:0;padding:6px 8px;font:10px/1.35 monospace;background:rgba(0,0,0,.65);color:#9f9;pointer-events:none;border-radius:6px';
      document.body.append(this.el);
    }
    this.el.hidden = false;
    this.t += dt; this.n++; this.sim += simMs; this.draw += drawMs;
    this.worst = Math.max(this.worst, dt * 1000);
    if (dt > 0.034) this.long++;
    if (this.t < 0.5) return;
    const i = view.renderer.info, heap = performance.memory?.usedJSHeapSize;
    let active = 0;
    for (const p of m.players) if (!p.off) active++;
    this.el.textContent = [
      `FPS ${(this.n / this.t).toFixed(0)}   frame ${(this.t / this.n * 1000).toFixed(1)} ms`,
      `worst ${this.worst.toFixed(0)} ms   long frames ${this.long}`,
      `physics+AI ${(this.sim / this.n).toFixed(2)} ms`,
      `draw (CPU side) ${(this.draw / this.n).toFixed(2)} ms`,
      `draw calls ${i.render.calls}   tris ${(i.render.triangles / 1000).toFixed(0)}k`,
      `geometries ${i.memory.geometries}   textures ${i.memory.textures}`,
      `players ${active}   JS heap ${heap ? (heap / 1048576).toFixed(0) + ' MB' : 'n/a'}`,
      `quality ${view.quality}   step ${view.governor.level}   scale ${view.renderer.getPixelRatio().toFixed(2)}`,
    ].join('\n');
    this.t = this.n = this.sim = this.draw = 0; this.worst = 0;
  }
}
