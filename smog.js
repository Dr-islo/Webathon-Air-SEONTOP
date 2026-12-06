/* =========================================================
   Smog layer: 2.5D volumetric fog + floating PM2.5 dust.
   Each particle has a depth (z). Near particles are bigger,
   faster, softer and shift more when the pointer moves
   (parallax), which gives the haze real depth.
   Density and tint follow the average AQI on screen.
   ========================================================= */
window.Smog = (function(){
  var reduced = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  var mobile = window.innerWidth < 900;

  // Tint ramp: clean = blue-white, moderate = grey, unhealthy = yellow-brown, hazardous = maroon-brown
  var STOPS = [ [0,[200,215,235]], [80,[175,175,170]], [150,[190,165,110]], [220,[150,110,70]], [320,[110,55,40]] ];
  function tint(aqi){
    for (var i=1;i<STOPS.length;i++){
      if (aqi <= STOPS[i][0]){
        var a=STOPS[i-1], b=STOPS[i], t=(aqi-a[0])/(b[0]-a[0]);
        return a[1].map(function(v,k){ return Math.round(v+(b[1][k]-v)*t); });
      }
    }
    return STOPS[STOPS.length-1][1];
  }
  function countFor(aqi){ var n = 40 + (Math.min(Math.max(aqi,50),320)-50)/270*260; return Math.round(mobile ? n/2 : n); }
  function dustFor(aqi){ var n = Math.max(0, (Math.min(aqi,350)-40)/310*120); return Math.round(mobile ? n/2 : n); }

  function Layer(canvas, hazeEl){
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.haze = hazeEl;
    this.target = 60; this.cur = 60; this.enabled = true; this.ps = []; this.dust = []; this.last = 0;
    this.px = 0; this.py = 0; this.tx = 0; this.ty = 0; // pointer parallax (eased)
    this.sprite = this.makeSprite();
    this.fog = document.createElement('canvas'); this.fctx = this.fog.getContext('2d');
    var self = this;
    this.resize(); window.addEventListener('resize', function(){ self.resize(); });
    window.addEventListener('pointermove', function(e){ self.tx = (e.clientX/window.innerWidth - .5); self.ty = (e.clientY/window.innerHeight - .5); }, { passive:true });
    document.addEventListener('visibilitychange', function(){ if (!document.hidden) self.loop(); });
    if (!reduced) this.loop(); else this.applyHaze();
  }
  // One soft radial sprite, re-used for every fog particle (fast)
  Layer.prototype.makeSprite = function(){
    var s = document.createElement('canvas'); s.width = s.height = 128;
    var g = s.getContext('2d'), gr = g.createRadialGradient(64,64,0,64,64,64);
    gr.addColorStop(0,'rgba(255,255,255,1)'); gr.addColorStop(.45,'rgba(255,255,255,.45)'); gr.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0,0,128,128); return s;
  };
  Layer.prototype.resize = function(){
    var r = this.c.parentElement.getBoundingClientRect(), d = 1; // 1x canvas: fog is soft anyway, and this keeps zooming smooth
    this.w = r.width; this.h = r.height; this.d = d;
    [this.c, this.fog].forEach(function(cv){ cv.width = r.width*d; cv.height = r.height*d; });
    this.c.style.width = r.width+'px'; this.c.style.height = r.height+'px';
    this.ctx.setTransform(d,0,0,d,0,0); this.fctx.setTransform(d,0,0,d,0,0);
  };
  Layer.prototype.spawn = function(){
    var z = .25 + Math.pow(Math.random(), 1.6)*.75; // most fog sits far away
    return { x: Math.random()*(this.w+200)-100, y: Math.random()*this.h, z: z, r: (18+Math.random()*50)*(.5+z),
      vx: (.08+Math.random()*.22)*(.4+z), ph: Math.random()*6.28, amp: .1+Math.random()*.3, o: .03+Math.random()*.08, life: 0 };
  };
  Layer.prototype.spawnDust = function(){
    var z = Math.random();
    return { x: Math.random()*this.w, y: Math.random()*this.h, z: z, r: .5 + z*1.8, vx: (.15+Math.random()*.35)*(.3+z), vy: (Math.random()-.5)*.15,
      ph: Math.random()*6.28, tw: .02+Math.random()*.04, life: 0 };
  };
  Layer.prototype.setAqi = function(aqi){ this.target = aqi || 0; if (reduced) { this.cur = this.target; this.applyHaze(); } };
  Layer.prototype.setEnabled = function(on){
    this.enabled = on; this.c.style.opacity = on ? 1 : 0; this.haze.style.visibility = on ? 'visible' : 'hidden';
    if (on && !reduced) this.loop();
  };
  Layer.prototype.applyHaze = function(){
    var a = this.cur, col = tint(Math.round(a/10)*10), op = Math.max(0, Math.min(.35, (a-40)/280*.35));
    // Only touch the DOM when the haze visibly changes (repainting a full-screen gradient every frame is expensive)
    var o = (this.enabled ? op : 0).toFixed(2), bg = 'radial-gradient(ellipse at 50% 40%, rgba('+col+',.25) 0%, rgba('+col+',.85) 100%)';
    if (o !== this._o){ this._o = o; this.haze.style.opacity = o; }
    if (bg !== this._bg){ this._bg = bg; this.haze.style.background = bg; }
  };
  Layer.prototype.loop = function(){
    if (this.running) return; this.running = true; var self = this;
    function frame(t){
      if (document.hidden || !self.enabled) { self.running = false; return; }
      requestAnimationFrame(frame);
      if (t - self.last < 15) return; // ~60fps cap
      if (self.frozen) { self.last = t; return; } // paused while the map zooms/pans (keeps it smooth)
      var dt = Math.min(3, (t - self.last)/16.7); self.last = t;
      // Ease toward the target AQI (~1.5s) and toward the pointer
      self.cur += (self.target - self.cur) * Math.min(1, .035*dt);
      self.px += (self.tx - self.px) * .05*dt; self.py += (self.ty - self.py) * .05*dt;
      var want = countFor(self.cur), wantD = dustFor(self.cur);
      while (self.ps.length < want) self.ps.push(self.spawn());
      if (self.ps.length > want) self.ps.length = Math.max(want, self.ps.length - 4);
      while (self.dust.length < wantD) self.dust.push(self.spawnDust());
      if (self.dust.length > wantD) self.dust.length = Math.max(wantD, self.dust.length - 3);
      var W = self.w, H = self.h, col = tint(self.cur), dens = .6 + Math.min(1, self.cur/250)*.8, PX = self.px*60, PY = self.py*40;

      // 1) Fog volume, drawn white on an offscreen canvas, then tinted in one pass
      var f = self.fctx; f.globalCompositeOperation = 'source-over'; f.clearRect(0,0,W,H);
      for (var i=0;i<self.ps.length;i++){
        var p = self.ps[i]; p.life = Math.min(1, p.life + .01*dt);
        p.x += p.vx*dt*(1+self.cur/300); p.ph += .01*dt; p.y += Math.sin(p.ph)*p.amp*dt*p.z;
        if (p.x - p.r > W + 80) { p.x = -p.r - 80; p.y = Math.random()*H; }
        if (p.y < -p.r) p.y = H + p.r; if (p.y > H + p.r) p.y = -p.r;
        f.globalAlpha = p.o * dens * p.life * (.55 + p.z*.6);
        var x = p.x - PX*p.z, y = p.y - PY*p.z;
        f.drawImage(self.sprite, x-p.r, y-p.r, p.r*2, p.r*2);
      }
      f.globalAlpha = 1; f.globalCompositeOperation = 'source-in';
      f.fillStyle = 'rgb('+col+')'; f.fillRect(0,0,W,H);

      var ctx = self.ctx; ctx.clearRect(0,0,W,H);
      ctx.drawImage(self.fog, 0, 0, W, H);

      // 2) PM2.5 dust motes: tiny glinting specks at different depths
      ctx.globalCompositeOperation = 'lighter';
      var dc = 'rgba(' + Math.min(255,col[0]+50) + ',' + Math.min(255,col[1]+40) + ',' + Math.min(255,col[2]+25) + ',';
      for (var j=0;j<self.dust.length;j++){
        var d = self.dust[j]; d.life = Math.min(1, d.life + .02*dt);
        d.x += d.vx*dt; d.y += (d.vy + Math.sin(d.ph)*.12)*dt; d.ph += d.tw*dt;
        if (d.x > W + 10) { d.x = -10; d.y = Math.random()*H; }
        if (d.y < -10) d.y = H + 10; if (d.y > H + 10) d.y = -10;
        var a = (.25 + .45*d.z) * (.6 + .4*Math.sin(d.ph*3)) * d.life;
        ctx.fillStyle = dc + a.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(d.x - PX*d.z*1.6, d.y - PY*d.z*1.6, d.r, 0, 6.283); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      self.applyHaze();
    }
    requestAnimationFrame(frame);
  };
  return { create: function(canvas, haze){ return new Layer(canvas, haze); }, tint: tint, reduced: reduced };
})();
