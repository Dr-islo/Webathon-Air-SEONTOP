/* =========================================================
   Smog particle layer: drifting fog whose density and tint
   follow the average AQI of what is visible on the map.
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
  function countFor(aqi){ var n = 40 + (Math.min(Math.max(aqi,50),320)-50)/270*560; return Math.round(mobile ? n/2 : n); }

  function Layer(canvas, hazeEl){
    this.c = canvas; this.ctx = canvas.getContext('2d'); this.haze = hazeEl;
    this.target = 60; this.cur = 60; this.enabled = true; this.ps = []; this.last = 0;
    this.sprite = this.makeSprite();
    var self = this;
    this.resize(); window.addEventListener('resize', function(){ self.resize(); });
    document.addEventListener('visibilitychange', function(){ if (!document.hidden) self.loop(); });
    if (!reduced) this.loop(); else this.applyHaze();
  }
  // One soft radial sprite, re-used for every particle (fast)
  Layer.prototype.makeSprite = function(){
    var s = document.createElement('canvas'); s.width = s.height = 128;
    var g = s.getContext('2d'), gr = g.createRadialGradient(64,64,0,64,64,64);
    gr.addColorStop(0,'rgba(255,255,255,1)'); gr.addColorStop(.45,'rgba(255,255,255,.45)'); gr.addColorStop(1,'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0,0,128,128); return s;
  };
  Layer.prototype.resize = function(){
    var r = this.c.parentElement.getBoundingClientRect(), d = Math.min(window.devicePixelRatio||1, 1.5);
    this.w = r.width; this.h = r.height; this.c.width = r.width*d; this.c.height = r.height*d;
    this.c.style.width = r.width+'px'; this.c.style.height = r.height+'px';
    this.ctx.setTransform(d,0,0,d,0,0);
  };
  Layer.prototype.spawn = function(anywhere){
    return { x: anywhere ? Math.random()*this.w : -100, y: Math.random()*this.h, r: 20+Math.random()*70,
      vx: .1+Math.random()*.3, ph: Math.random()*6.28, amp: .1+Math.random()*.3, o: .03+Math.random()*.09, life: 0 };
  };
  Layer.prototype.setAqi = function(aqi){ this.target = aqi || 0; if (reduced) { this.cur = this.target; this.applyHaze(); } };
  Layer.prototype.setEnabled = function(on){
    this.enabled = on; this.c.style.opacity = on ? 1 : 0; this.haze.style.visibility = on ? 'visible' : 'hidden';
    if (on && !reduced) this.loop();
  };
  Layer.prototype.applyHaze = function(){
    var a = this.cur, col = tint(a), op = Math.max(0, Math.min(.35, (a-40)/280*.35));
    this.haze.style.opacity = this.enabled ? op : 0;
    this.haze.style.background = 'radial-gradient(ellipse at 50% 40%, rgba('+col+',.25) 0%, rgba('+col+',.85) 100%)';
  };
  Layer.prototype.loop = function(){
    if (this.running) return; this.running = true; var self = this;
    function frame(t){
      if (document.hidden || !self.enabled) { self.running = false; return; }
      requestAnimationFrame(frame);
      if (t - self.last < 15) return; // ~60fps cap
      var dt = Math.min(3, (t - self.last)/16.7); self.last = t;
      // Ease toward the target AQI over ~1.5s
      self.cur += (self.target - self.cur) * Math.min(1, .035*dt);
      var want = countFor(self.cur);
      while (self.ps.length < want) self.ps.push(self.spawn(true));
      if (self.ps.length > want) self.ps.length = Math.max(want, self.ps.length - 4);
      var ctx = self.ctx, col = tint(self.cur), dens = .6 + Math.min(1, self.cur/250)*.8;
      ctx.clearRect(0,0,self.w,self.h);
      ctx.globalCompositeOperation = 'source-over';
      for (var i=0;i<self.ps.length;i++){
        var p = self.ps[i]; p.life = Math.min(1, p.life + .01*dt);
        p.x += p.vx*dt*(1+self.cur/300); p.ph += .01*dt; p.y += Math.sin(p.ph)*p.amp*dt;
        if (p.x - p.r > self.w) { p.x = -p.r; p.y = Math.random()*self.h; }
        if (p.y < -p.r) p.y = self.h + p.r; if (p.y > self.h + p.r) p.y = -p.r;
        ctx.globalAlpha = p.o * dens * p.life;
        ctx.drawImage(self.sprite, p.x-p.r, p.y-p.r, p.r*2, p.r*2);
      }
      // Tint every white particle with the AQI colour in one pass
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-in';
      ctx.fillStyle = 'rgb('+col+')'; ctx.fillRect(0,0,self.w,self.h);
      ctx.globalCompositeOperation = 'source-over';
      self.applyHaze();
    }
    requestAnimationFrame(frame);
  };
  return { create: function(canvas, haze){ return new Layer(canvas, haze); }, tint: tint, reduced: reduced };
})();
