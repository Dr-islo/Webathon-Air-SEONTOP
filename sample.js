// ---- Fallback hourly readings (deterministic, fixed seed) ----
(function(){
  // Mulberry32 seeded PRNG so the demo looks identical every time
  function rng(seed){ return function(){ seed|=0; seed=seed+0x6D2B79F5|0; var t=Math.imul(seed^seed>>>15,1|seed); t=t+Math.imul(t^t>>>7,61|t)^t; return ((t^t>>>14)>>>0)/4294967296; }; }
  var rand = rng(2026);
  var TYPE_FACTOR = { "industrial":1.24, "old-city":1.2, "commercial":1.06, "residential":1.0, "green":0.86 };
  // Smog-shaped daily curve: worst 22:00-08:00, best 13:00-16:00
  function curve(h){ return 1 + 0.28*Math.cos((h-3)/24*2*Math.PI) + (h>=13&&h<=16 ? -0.08 : 0); }
  function series(base){ var out=[]; for(var h=0;h<24;h++){ out.push(Math.max(15, Math.round(base*curve(h)*(0.92+rand()*0.16)))); } return out; }
  var S = {};
  window.AREAS.forEach(function(c){
    S[c.id] = series(c.baselineAqi);
    c.neighborhoods.forEach(function(n){
      n.baselineAqi = Math.round(c.baselineAqi * (TYPE_FACTOR[n.type]||1));
      S[n.id] = series(n.baselineAqi);
    });
  });
  window.SAMPLE_AQI = S; // { areaId: [24 hourly US AQI values] }
})();
