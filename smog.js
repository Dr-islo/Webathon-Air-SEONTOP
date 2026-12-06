/* =========================================================
   Smog layer: 2.5D volumetric fog.
   - Ambient fog particles with depth (z) and pointer parallax
   - Smoke clouds pinned to each city / neighborhood on the map,
     swirling, sized and thickened by that place's AQI
   - Floating PM2.5 dust motes
   - Cursor "wind" parts the smoke; zooming pushes through it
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
  function countFor(aqi){ var n = 30 + (Math.min(Math.max(aqi,50),320)-50)/270*380; return Math.round(mobile ? n/2 : n); }
  function dustFor(aqi){ var n = Math.max(0, (Math.min(aqi,350)-40)/310*260); return Math.round(mobile ? n/2 : n); }

  function Layer(canvas, hazeEl){
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.haze = hazeEl;
    this.target = 60; this.cur = 60; this.enabled = true; this.ps = []; this.dust = []; this.last = 0;
    this.px = 0; this.py = 0; this.tx = 0; this.ty = 0;  // pointer parallax (eased)
    this.mx = -9999; this.my = -9999;                    // pointer in canvas space (wind)
    this.zoom = 5.5; this.boost = 0; this.sources = []; this.time = 0;
    this.sprite = this.makeSprite();
    this.fog = document.createElement('canvas'); this.fctx = this.fog.getContext('2d');
    var self = this;
    this.resize(); window.addEventListener('resize', function(){ self.resize(); });
    window.addEventListener('pointermove', function(e){
      self.tx = (e.clientX/window.innerWidth - .5); self.ty = (e.clientY/window.innerHeight - .5);
      var r = self.c.getBoundingClientRect(); self.mx = e.clientX - r.left; self.my = e.clientY - r.top;
    }, { passive:true });
    document.addEventListener('visibilitychange', function(){ if (!document.hidden) self.loop(); });
    if (!reduced) this.loop(); else this.applyHaze();
  }
  // One soft radial sprite, re-used for every puff (fast)
  Layer.prototype.makeSprite = function(){
    var s = document.createElement('canvas'); s.width = s.height = 128;
    var g = s.getContext('2d'), gr = g.createRadialGradient(64,64,0,64,64,64);
    gr.addColorStop(0,'rgba(255,255,255,1)'); gr.addColorStop(.45,'rgba(255,255,255,.45)'); gr.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0,0,128,128); return s;
  };
  Layer.prototype.resize = function(){
    var r = this.c.parentElement.getBoundingClientRect(), d = Math.min(window.devicePixelRatio||1, 1.5);
    this.w = r.width; this.h = r.height;
    [this.c, this.fog].forEach(function(cv){ cv.width = Math.max(1, r.width*d); cv.height = Math.max(1, r.height*d); });
    this.c.style.width = r.width+'px'; this.c.style.height = r.height+'px';
    this.ctx.setTransform(d,0,0,d,0,0); this.fctx.setTransform(d,0,0,d,0,0);
  };
  Layer.prototype.spawn = function(){
    var z = .25 + Math.pow(Math.random(), 1.6)*.75; // most fog sits far away
    return { x: Math.random()*(this.w+200)-100, y: Math.random()*this.h, z: z, r: (18+Math.random()*50)*(.5+z),
      vx: (.08+Math.random()*.22)*(.4+z), wx: 0, wy: 0, ph: Math.random()*6.28, amp: .1+Math.random()*.3, o: .03+Math.random()*.08, life: 0 };
  };
  Layer.prototype.spawnDust = function(){
    var z = Math.random();
    return { x: Math.random()*this.w, y: Math.random()*this.h, z: z, r: .5 + z*1.8, vx: (.15+Math.random()*.35)*(.3+z), vy: (Math.random()-.5)*.15,
      ph: Math.random()*6.28, tw: .02+Math.random()*.04, life: 0 };
  };
  Layer.prototype.setAqi = function(aqi){ this.target = aqi || 0; if (reduced) { this.cur = this.target; this.applyHaze(); } };
  Layer.prototype.setZoom = function(z){ this.zoom = z; };
  // [{x, y, aqi, kind}] in canvas pixels — smoke clouds pinned to places
  Layer.prototype.setSources = function(list){ this.sources = list || []; };
  // Called when the camera flies: briefly thicken the haze, as if pushing through cloud
  Layer.prototype.pulse = function(){ if (!reduced) this.boost = 1; };
  Layer.prototype.setEnabled = function(on){
    this.enabled = on; this.c.style.opacity = on ? 1 : 0; this.haze.style.visibility = on ? 'visible' : 'hidden';
    if (on && !reduced) this.loop();
  };
  Layer.prototype.applyHaze = function(){
    var a = this.cur, col = tint(a), op = Math.max(0, Math.min(.35, (a-40)/280*.35));
    op = Math.min(.55, op * (this.zoom >= 10 ? .7 : 1) + this.boost*.22);
    this.haze.style.opacity = this.enabled ? op : 0;
    this.haze.style.background = 'radial-gradient(ellipse at 50% 40%, rgba('+col+',.25) 0%, rgba('+col+',.85) 100%)';
  };
  Layer.prototype.loop = function(){
    if (this.running) return; this.running = true; var self = this;
    function frame(t){
      if (document.hidden || !self.enabled) { self.running = false; return; }
      requestAnimationFrame(frame);
      if (t - self.last < 15) return; // ~60fps cap
      var dt = Math.min(3, (t - self.last)/16.7); self.last = t; self.time += dt;
      // Ease toward the target AQI (~1.2s), the pointer, and decay the fly-through boost
      self.cur += (self.target - self.cur) * Math.min(1, .05*dt);
      self.px += (self.tx - self.px) * .05*dt; self.py += (self.ty - self.py) * .05*dt;
      self.boost = Math.max(0, self.boost - .012*dt);
      var z = self.zoom, street = Math.max(0, Math.min(1, (z-7)/4)); // 0 = country, 1 = street level
      var sizeK = 1.35 - street*.6, alphaK = (1 - street*.4) * (1 + self.boost*.9), speedK = 1 + street*.4;
      var want = countFor(self.cur), wantD = dustFor(self.cur);
      while (self.ps.length < want) self.ps.push(self.spawn());
      if (self.ps.length > want) self.ps.length = Math.max(want, self.ps.length - 4);
      while (self.dust.length < wantD) self.dust.push(self.spawnDust());
      if (self.dust.length > wantD) self.dust.length = Math.max(wantD, self.dust.length - 3);
      var W = self.w, H = self.h, col = tint(self.cur), dens = .6 + Math.min(1, self.cur/250)*.8, PX = self.px*60, PY = self.py*40;
      var MX = self.mx, MY = self.my;

      // 1) Fog volume, drawn white offscreen, then tinted in one pass
      var f = self.fctx; f.globalCompositeOperation = 'source-over'; f.clearRect(0,0,W,H);

      // 1a) Smoke clouds pinned to places: swirling puffs around each polluted area
      var T = self.time*.004;
      for (var s=0;s<self.sources.length;s++){
        var src = self.sources[s], a = src.aqi; if (a < 70) continue;
        var sev = Math.min(1, (a-70)/230), n = 3 + Math.round(sev*5);
        var base = (src.kind === 'city' ? 34 : 22) + sev*(src.kind === 'city' ? 70 : 38);
        base *= (src.kind === 'city' ? (1 + Math.max(0, 7-z)*.08) : 1) * (1 + self.boost*.5);
        for (var k=0;k<n;k++){
          var ang = T*(.6 + (k%3)*.25)*(k%2 ? 1 : -1) + k*2.399 + s;
          var orb = base*(.25 + .35*((k*37)%10)/10);
          var cx = src.x + Math.cos(ang)*orb, cy = src.y + Math.sin(ang)*orb*.7;
          var rr = base*(.7 + .35*Math.sin(T*2 + k));
          f.globalAlpha = Math.min(.5, (.07 + sev*.16) * (1 - street*.25) * (1 + self.boost*.6));
          f.drawImage(self.sprite, cx-rr, cy-rr, rr*2, rr*2);
        }
      }

      // 1b) Ambient drifting fog with depth, parallax and cursor wind
      for (var i=0;i<self.ps.length;i++){
        var p = self.ps[i]; p.life = Math.min(1, p.life + .01*dt);
        var dx = p.x - MX, dy = p.y - MY, d2 = dx*dx + dy*dy;
        if (d2 < 14400 && d2 > 1){ var dd = Math.sqrt(d2), push = (1 - dd/120)*.6; p.wx += dx/dd*push; p.wy += dy/dd*push; }
        p.wx *= .94; p.wy *= .94;
        p.x += (p.vx*(1+self.cur/300)*speedK + p.wx)*dt; p.ph += .01*dt; p.y += (Math.sin(p.ph)*p.amp*p.z + p.wy)*dt;
        if (p.x - p.r > W + 80) { p.x = -p.r - 80; p.y = Math.random()*H; }
        if (p.y < -p.r*2) p.y = H + p.r; if (p.y > H + p.r*2) p.y = -p.r;
        var r = p.r*sizeK;
        f.globalAlpha = Math.min(1, p.o * dens * p.life * (.55 + p.z*.6) * alphaK);
        f.drawImage(self.sprite, p.x - PX*p.z - r, p.y - PY*p.z - r, r*2, r*2);
      }
      f.globalAlpha = 1; f.globalCompositeOperation = 'source-in';
      f.fillStyle = 'rgb('+col+')'; f.fillRect(0,0,W,H);

      var ctx = self.ctx; ctx.clearRect(0,0,W,H);
      ctx.drawImage(self.fog, 0, 0, W, H);

      // 2) PM2.5 dust motes: tiny glinting specks at different depths
      ctx.globalCompositeOperation = 'lighter';
      var dc = 'rgba(' + Math.min(255,col[0]+50) + ',' + Math.min(255,col[1]+40) + ',' + Math.min(255,col[2]+25) + ',';
      for (var j=0;j<self.dust.length;j++){
        var m = self.dust[j]; m.life = Math.min(1, m.life + .02*dt);
        m.x += m.vx*dt*speedK; m.y += (m.vy + Math.sin(m.ph)*.12)*dt; m.ph += m.tw*dt;
        if (m.x > W + 10) { m.x = -10; m.y = Math.random()*H; }
        if (m.y < -10) m.y = H + 10; if (m.y > H + 10) m.y = -10;
        var al = (.25 + .45*m.z) * (.6 + .4*Math.sin(m.ph*3)) * m.life;
        ctx.fillStyle = dc + al.toFixed(3) + ')';
        ctx.beginPath(); ctx.arc(m.x - PX*m.z*1.6, m.y - PY*m.z*1.6, m.r, 0, 6.283); ctx.fill();
      }
      ctx.globalCompositeOperation = 'source-over';
      self.applyHaze();
    }
    requestAnimationFrame(frame);
  };
  return { create: function(canvas, haze){ return new Layer(canvas, haze); }, tint: tint, reduced: reduced };
})();
