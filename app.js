/* =========================================================
   SmogSense app logic
   One state object, one render() path.
   ========================================================= */
(function(){
'use strict';

/* ---------- 1. Scales & helpers ---------- */
var CATS = [
  { key:'good', name:'Good', color:'#00e400', aqi:[0,50],    pm25:[0,9],       pm10:[0,54] },
  { key:'mod',  name:'Moderate', color:'#ffff00', aqi:[51,100], pm25:[9.1,35.4], pm10:[55,154] },
  { key:'usg',  name:'Unhealthy for sensitive groups', short:'Sensitive groups', color:'#ff7e00', aqi:[101,150], pm25:[35.5,55.4], pm10:[155,254] },
  { key:'unh',  name:'Unhealthy', color:'#ff0000', aqi:[151,200], pm25:[55.5,125.4], pm10:[255,354] },
  { key:'vun',  name:'Very unhealthy', color:'#8f3f97', aqi:[201,300], pm25:[125.5,225.4], pm10:[355,424] },
  { key:'haz',  name:'Hazardous', color:'#7e0023', aqi:[301,500], pm25:[225.5,325.4], pm10:[425,604] }
];
var TYPES = [ ['residential','Residential'], ['industrial','Industrial'], ['commercial','Commercial'], ['old-city','Old city'], ['green','Green / planned'] ];
var UNITS = { aqi:'US AQI', pm25:'PM2.5 (µg/m³)', pm10:'PM10 (µg/m³)' };

function catIndex(v, p){ p = p||'aqi'; for (var i=0;i<CATS.length;i++){ if (v <= CATS[i][p][1] + (p==='aqi'?0.99:0.05)) return i; } return 5; }
function catOf(v,p){ return CATS[catIndex(v,p)]; }
// EPA piecewise-linear conversion between AQI and concentration
function aqiToConc(aqi, p){ var c = catOf(aqi,'aqi'), a=c.aqi, k=c[p]; return k[0] + (Math.min(aqi,500)-a[0])*(k[1]-k[0])/(a[1]-a[0]); }
function concToAqi(x, p){ var c = catOf(x,p), a=c.aqi, k=c[p]; return Math.round(a[0] + (Math.min(x,k[1])-k[0])*(a[1]-a[0])/(k[1]-k[0])); }
function esc(s){ return String(s).replace(/[&<>"']/g, function(m){ return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]; }); }
function $(id){ return document.getElementById(id); }
function pad(h){ h = h % 24; return (h<10?'0':'')+h+':00'; }
function avg(a){ var s=0,n=0; a.forEach(function(v){ if (v!=null){ s+=v; n++; } }); return n ? s/n : 0; }
function lightText(c){ return c==='#8f3f97' || c==='#7e0023' || c==='#ff0000'; }
function pkHour(){ try { return +new Intl.DateTimeFormat('en-GB',{hour:'numeric',hourCycle:'h23',timeZone:'Asia/Karachi'}).format(new Date()) % 24; } catch(e){ return new Date().getHours(); } }

/* ---------- 2. Flatten areas into one index ---------- */
var AREA = {}, CITIES = [], HOODS = [];
window.AREAS.forEach(function(c){
  var city = { id:c.id, name:c.name, lat:c.lat, lng:c.lng, zoomTo:c.zoomTo, kind:'city', city:c.name, hasHoods:c.neighborhoods.length>0, type:null };
  AREA[c.id] = city; CITIES.push(city);
  c.neighborhoods.forEach(function(n){
    var h = { id:n.id, name:n.name, lat:n.lat, lng:n.lng, kind:'hood', city:c.name, cityId:c.id, type:n.type };
    AREA[n.id] = h; HOODS.push(h);
  });
});

/* ---------- 3. State ---------- */
var DEFAULT_FILTERS = { cats:[true,true,true,true,true,true], types:{residential:true,industrial:true,commercial:true,'old-city':true,green:true}, smog:true };
var state = {
  zoom: 5, hour: pkHour(), pollutant:'aqi', view:'map',
  filters: JSON.parse(JSON.stringify(DEFAULT_FILTERS)),
  selectedId: null, dataSource: 'loading',
  data: {}   // id -> { aqi:[24], pm25:[24], pm10:[24], live:bool }
};
try { var saved = JSON.parse(localStorage.getItem('smogsense.filters')||'null'); if (saved && saved.cats && saved.types) { state.filters = saved; } } catch(e){}
try { var sp = localStorage.getItem('smogsense.pollutant'); if (sp && UNITS[sp]) state.pollutant = sp; } catch(e){}
function saveFilters(){ try { localStorage.setItem('smogsense.filters', JSON.stringify(state.filters)); localStorage.setItem('smogsense.pollutant', state.pollutant); } catch(e){} }

/* ---------- 4. Data: sample first, then live ---------- */
function fromAqiSeries(aqi){ return { aqi:aqi.slice(), pm25:aqi.map(function(a){ return +aqiToConc(a,'pm25').toFixed(1); }), pm10:aqi.map(function(a){ return Math.round(aqiToConc(a,'pm10')); }), live:false }; }
function loadSample(){ Object.keys(AREA).forEach(function(id){ state.data[id] = fromAqiSeries(window.SAMPLE_AQI[id]); }); }
loadSample();

var API = 'https://air-quality-api.open-meteo.com/v1/air-quality';
function fetchAQ(list){
  var ctl = new AbortController(), t = setTimeout(function(){ ctl.abort(); }, 6000);
  var url = API + '?latitude=' + list.map(function(a){ return a.lat; }).join(',') + '&longitude=' + list.map(function(a){ return a.lng; }).join(',') +
    '&hourly=pm2_5,pm10,us_aqi&current=us_aqi,pm2_5,pm10&timezone=Asia%2FKarachi&forecast_days=1';
  return fetch(url, { signal: ctl.signal }).then(function(r){ clearTimeout(t); if (!r.ok) throw new Error('HTTP '+r.status); return r.json(); })
    .then(function(j){ return Array.isArray(j) ? j : [j]; }); // batched = array, single = object
}
// Merge one Open-Meteo location into state.data; fills gaps from sample
function mergeLive(id, loc){
  var h = loc && loc.hourly; if (!h || !h.us_aqi) return false;
  var s = state.data[id], out = { aqi:[], pm25:[], pm10:[], live:true }, good = 0;
  for (var i=0;i<24;i++){
    var a = h.us_aqi[i], p2 = h.pm2_5 && h.pm2_5[i], p10 = h.pm10 && h.pm10[i];
    if (a == null && p2 != null) a = concToAqi(p2,'pm25');
    if (a != null) good++;
    out.aqi.push(a != null ? Math.round(a) : s.aqi[i]);
    out.pm25.push(p2 != null ? +p2.toFixed(1) : +aqiToConc(out.aqi[i],'pm25').toFixed(1));
    out.pm10.push(p10 != null ? Math.round(p10) : Math.round(aqiToConc(out.aqi[i],'pm10')));
  }
  if (good < 12) return false;
  state.data[id] = out; return true;
}
// If a city is live but its neighborhoods aren't (yet), scale their sample to the city's live level
function scaleHoodsToCity(cityId){
  var cityLive = state.data[cityId]; if (!cityLive || !cityLive.live) return;
  var ratio = avg(cityLive.aqi) / avg(window.SAMPLE_AQI[cityId]);
  HOODS.forEach(function(h){ if (h.cityId===cityId && !state.data[h.id].live){
    var d = fromAqiSeries(window.SAMPLE_AQI[h.id].map(function(v){ return Math.max(10, Math.round(v*ratio)); }));
    d.live = true; d.estimated = true; state.data[h.id] = d;
  }});
}
// CAMS cells are ~10 km wide, so neighborhoods in one city often share a value.
// Adjust by land use (industrial and old-city areas run hotter, green areas cleaner).
var TYPE_FACTOR = { 'industrial':1.22, 'old-city':1.18, 'commercial':1.06, 'residential':1, 'green':0.86 };
function localise(h){
  var d = state.data[h.id], f = TYPE_FACTOR[h.type] || 1;
  d.aqi = d.aqi.map(function(a){ return Math.min(500, Math.round(a*f)); });
  d.pm25 = d.pm25.map(function(p){ return +(p*f).toFixed(1); });
  d.pm10 = d.pm10.map(function(p){ return Math.round(p*f); });
  d.estimated = true;
}
function loadLiveCities(){
  return fetchAQ(CITIES).then(function(arr){
    if (window.console && console.debug) console.debug('[SmogSense] Open-Meteo sample response', arr[0]);
    var ok = 0; CITIES.forEach(function(c,i){ if (mergeLive(c.id, arr[i])) { ok++; scaleHoodsToCity(c.id); } });
    if (ok < CITIES.length/2) throw new Error('too few');
    state.dataSource = 'live';
  }).catch(function(){ loadSample(); state.dataSource = 'sample'; });
}
var hoodFetched = {};
function loadLiveHoods(cityIds){
  if (state.dataSource !== 'live') return;
  var list = HOODS.filter(function(h){ return cityIds.indexOf(h.cityId) >= 0 && !hoodFetched[h.cityId]; });
  if (!list.length) return;
  cityIds.forEach(function(id){ hoodFetched[id] = true; });
  fetchAQ(list).then(function(arr){ list.forEach(function(h,i){ if (mergeLive(h.id, arr[i])) localise(h); }); render(); }).catch(function(){ /* keep scaled estimate */ });
}

/* ---------- 5. Map ---------- */
var dark = !(window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches);
var map = L.map('map', { zoomControl:false, minZoom:5, maxZoom:15, zoomSnap:0.5,
  maxBounds: L.latLngBounds([22.0, 59.0], [38.5, 80.0]), maxBoundsViscosity: 1 }).setView([30.0, 69.6], 5.5);
L.control.zoom({ position:'bottomright' }).addTo(map);
// Basemap: CARTO (with our key) and an automatic switch to Esri if CARTO tiles fail
var CARTO_KEY = 'cb1_5lrc_1_df3f104fa323ae9c6ffb15bd';
var esri = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_' + (dark ? 'Dark' : 'Light') + '_Gray_Base/MapServer/tile/{z}/{y}/{x}', {
  maxZoom:16, attribution:'Tiles © Esri, HERE, Garmin, © OpenStreetMap contributors · Data: Open-Meteo (CAMS)'
});
var carto = L.tileLayer('https://basemaps.cartocdn.com/rastertiles/' + (dark ? 'dark_all' : 'voyager') + '/{z}/{x}/{y}{r}.png?key=' + CARTO_KEY, {
  maxZoom:19, attribution:'© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors, © <a href="https://carto.com/attributions">CARTO</a> · Data: Open-Meteo (CAMS)'
}).addTo(map);
var tileErrors = 0;
carto.on('tileerror', function(){ if (++tileErrors === 4 && map.hasLayer(carto)) { map.removeLayer(carto); esri.addTo(map); } });
// ---- Show only Pakistan: dim everything outside its outline (soft-edged mask) ----
var PK = [[25.05,61.6],[25.6,61.75],[26.3,62.3],[26.65,63.2],[27.2,63.3],[27.9,62.8],[28.25,62.75],[28.6,61.9],[29.4,61.0],[29.86,60.87],[29.55,62.5],[29.4,63.6],[29.5,64.5],[29.55,65.0],[29.95,66.25],[30.9,66.4],[31.3,67.0],[31.5,68.0],[31.8,68.6],[31.95,69.3],[32.6,69.25],[33.0,69.5],[33.4,70.0],[33.7,70.3],[33.95,69.9],[34.05,70.9],[34.5,71.1],[35.0,71.5],[35.6,71.6],[36.0,71.2],[36.5,71.5],[36.9,72.3],[37.0,73.7],[37.05,74.5],[36.85,75.3],[36.6,75.8],[36.0,76.2],[35.7,76.8],[35.5,77.8],[35.1,77.0],[34.65,76.6],[34.5,75.7],[34.6,74.8],[34.35,73.95],[33.95,74.0],[33.6,74.0],[33.15,74.3],[32.95,74.6],[32.5,74.75],[32.0,74.65],[31.6,74.6],[31.1,74.6],[30.8,74.0],[30.4,73.4],[29.9,73.4],[29.5,72.9],[29.0,72.3],[28.4,71.0],[27.8,70.6],[27.2,70.0],[26.6,70.2],[25.9,70.1],[25.4,70.65],[24.7,71.1],[24.3,70.6],[24.2,69.6],[24.3,68.8],[23.7,68.2],[23.7,67.5],[24.3,67.2],[24.8,66.7],[25.4,66.4],[25.4,65.5],[25.3,64.5],[25.2,63.5],[25.15,62.3]];
L.polygon([[[-85,-179],[-85,179],[85,179],[85,-179]], PK], { className:'pk-mask', stroke:false, fillColor: dark ? '#0c0c0e' : '#ececef', fillOpacity: .88, interactive:false }).addTo(map);
L.polygon(PK, { className:'pk-edge', fill:false, color: dark ? '#9fb4d9' : '#4a5a78', weight:1.4, opacity:.35, interactive:false }).addTo(map);

var smogCanvas = document.createElement('canvas'); smogCanvas.id = 'smog'; map.getContainer().appendChild(smogCanvas);
var smog = window.Smog.create(smogCanvas, $('haze'));

// One marker per area (CSS divIcon, no images). Updated in place by render().
var markers = {}, hoodIdx = {};
Object.keys(AREA).forEach(function(id){
  var a = AREA[id];
  var stagger = a.kind === 'hood' ? Math.min(350, (hoodIdx[a.cityId] = (hoodIdx[a.cityId]||0) + 1) * 35) : 0;
  var m = L.marker([a.lat, a.lng], { icon: L.divIcon({ className:'mk ' + a.kind, html:'<div class="b"></div><div class="lab">'+esc(a.name)+'</div>', iconSize:[0,0] }), keyboard:false });
  m.bindTooltip('', { className:'tt', direction:'top', offset:[0,-18], opacity:1 });
  m.on('click', function(){ select(id, true); });
  m.addTo(map); markers[id] = m;
  if (m.getElement()) m.getElement().style.setProperty('--d', stagger + 'ms');
});

/* ---------- 6. Derived values ---------- */
function val(id, h, p){ var d = state.data[id]; return d ? d[p||state.pollutant][h==null?state.hour:h] : 0; }
function aqiAt(id, h){ return val(id, h, 'aqi'); }
function passes(id){
  var a = AREA[id], v = val(id);
  if (!state.filters.cats[catIndex(v, state.pollutant)]) return false;
  if (a.kind === 'hood' && !state.filters.types[a.type]) return false;
  return true;
}
// How visible each tier is at the current zoom: 1 = shown, .5 = cross-fading, 0 = hidden
function tierVisible(a){
  var z = state.zoom;
  if (a.kind === 'city'){ if (!a.hasHoods) return 1; return z < 9 ? 1 : (z < 10 ? .5 : 0); }
  return z >= 10 ? 1 : (z >= 9 ? .5 : 0);
}
function visibleIds(){
  var b = map.getBounds(), out = [];
  Object.keys(AREA).forEach(function(id){ var a = AREA[id]; if (tierVisible(a) > 0 && passes(id) && b.contains([a.lat,a.lng])) out.push(id); });
  return out;
}

/* ---------- 7. Render ---------- */
function render(){
  var p = state.pollutant, z = state.zoom;
  $('view-map').classList.toggle('show-labels', z >= 11);
  Object.keys(markers).forEach(function(id){
    var a = AREA[id], el = markers[id].getElement(); if (!el) return;
    var v = val(id), c = catOf(v, p), tier = tierVisible(a), ok = passes(id);
    var aq = aqiAt(id), size = a.kind === 'city' ? Math.round(30 + Math.min(aq,350)/350*22) : Math.round(26 + Math.min(aq,350)/350*10);
    var b = el.firstChild;
    b.style.width = b.style.height = size + 'px';
    b.style.background = c.color; el.style.setProperty('--glow', c.color); el.style.setProperty('--off', (size/2)+'px');
    b.textContent = Math.round(v);
    el.classList.toggle('dark-text', lightText(c.color));
    el.classList.toggle('gone', tier === 0 || !ok);
    el.classList.toggle('half', tier > 0 && tier < 1 && ok);
    el.classList.toggle('sel', id === state.selectedId);
    el.classList.toggle('pulse', aq > 150 && tier > 0 && ok);
    el.classList.toggle('haz', aq > 300);
    markers[id].setZIndexOffset(a.kind === 'city' ? 1000 : aq);
    markers[id].setTooltipContent('<b>'+esc(a.name)+'</b>'+(a.kind==='hood'?' <span>· '+esc(a.city)+'</span>':'')+'<br>'+(p==='aqi'?'AQI '+v:(p==='pm25'?'PM2.5 ':'PM10 ')+v+' µg/m³')+' · <span>'+esc(c.name)+'</span>');
  });
  var vis = visibleIds();
  $('emptyHint').hidden = vis.length > 0 || state.view !== 'map';
  smog.setAqi(vis.length ? avg(vis.map(function(id){ return aqiAt(id); })) : 40);
  updateSmogSources();
  renderStatus(); renderHourLabel(); renderSpark(vis); renderPanel(); renderRankings(vis); renderSidebar();
  $('subtitle').textContent = z >= 9.5 ? (nearestCity() || 'Pakistan') : 'Pakistan · ' + CITIES.length + ' cities';
}
// Feed the smog layer the on-screen position + AQI of every visible place (clouds pinned to the map)
function updateSmogSources(){
  var list = [], size = map.getSize();
  Object.keys(AREA).forEach(function(id){
    var a = AREA[id]; if (tierVisible(a) === 0 || !passes(id)) return;
    var pt = map.latLngToContainerPoint([a.lat, a.lng]);
    if (pt.x < -150 || pt.y < -150 || pt.x > size.x + 150 || pt.y > size.y + 150) return;
    list.push({ x: pt.x, y: pt.y, aqi: aqiAt(id), kind: a.kind });
  });
  smog.setSources(list); smog.setZoom(map.getZoom());
}
function nearestCity(){ var c = map.getCenter(), best=null, bd=1e9; CITIES.forEach(function(x){ var d = Math.pow(x.lat-c.lat,2)+Math.pow(x.lng-c.lng,2); if (d<bd){bd=d;best=x;} }); return best && bd < 0.5 ? best.name : null; }

function renderStatus(){
  var s = $('status'), t = s.querySelector('span');
  s.className = 'status ' + state.dataSource;
  t.textContent = state.dataSource === 'live' ? 'Live' : state.dataSource === 'sample' ? 'Sample data' : 'Loading';
  s.title = state.dataSource === 'live' ? 'Live readings from Open-Meteo (CAMS model)' : 'Open-Meteo unreachable, showing bundled sample data';
}
function renderHourLabel(){
  var r = $('hour'), pct = state.hour/23, w = r.offsetWidth || 300;
  r.value = state.hour;
  var lab = $('hourLabel'); lab.textContent = 'Today ' + pad(state.hour) + (state.hour === pkHour() ? ' · now' : '');
  lab.style.left = (10 + pct*(w-20)) + 'px';
}
function renderSpark(vis){
  var ids = vis.length ? vis : CITIES.map(function(c){ return c.id; });
  var series = []; for (var h=0;h<24;h++) series.push(avg(ids.map(function(id){ return aqiAt(id,h); })));
  var max = Math.max.apply(null, series.concat([100])), W=230, H=30;
  var pts = series.map(function(v,i){ return [(i/23*W).toFixed(1), (H - v/max*(H-4) - 1).toFixed(1)]; });
  var line = pts.map(function(p,i){ return (i?'L':'M')+p[0]+' '+p[1]; }).join(' ');
  var col = catOf(series[state.hour]).color;
  $('spark').innerHTML = '<defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="'+col+'" stop-opacity=".35"/><stop offset="1" stop-color="'+col+'" stop-opacity="0"/></linearGradient></defs>'+
    '<path d="'+line+' L'+W+' '+H+' L0 '+H+' Z" fill="url(#sg)"/><path d="'+line+'" fill="none" stroke="'+col+'" stroke-opacity=".7" stroke-width="1.2" vector-effect="non-scaling-stroke"/>';
}

/* ---------- 8. Detail panel ---------- */
var ADVICE = [
  [['leaf','Great air. Open the windows and get outside.'],['run','Perfect for a run, cricket or a walk.']],
  [['leaf','Air is acceptable for most people.'],['heart','Very sensitive people: keep long outdoor workouts short.'],['window','Fine to ventilate the house.']],
  [['mask','Kids, elderly and asthma patients: wear a mask outdoors.'],['run','Move hard exercise indoors or to the afternoon.'],['window','Ventilate only during the best hours below.']],
  [['mask','Wear an N95 / KN95 mask outdoors, not a cloth one.'],['window','Keep windows and doors closed.'],['run','Skip outdoor exercise today.'],['heart','Keep children and elderly indoors as much as possible.']],
  [['mask','N95 mask is a must if you go out at all.'],['home','Stay indoors. Run an air purifier if you have one.'],['window','Seal windows; avoid frying or burning anything inside.'],['heart','Watch for coughing, chest tightness or headaches.']],
  [['home','Health emergency. Stay inside; schools should stay closed.'],['mask','N95 mask even for short trips outside.'],['window','Keep every window shut; wet-mop instead of sweeping.'],['heart','Seek medical help for breathing trouble.']]
];
var ICON = {
  leaf:'<path d="M4 16C4 8 9 4 16 4c0 7-4 12-12 12zM4 16l6-6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>',
  run:'<circle cx="12" cy="4" r="1.8" fill="currentColor"/><path d="M6 17l3-4 3 2 1-5-4-1-3 3M13 10l2 3h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>',
  heart:'<path d="M10 16s-6-3.6-6-8a3.2 3.2 0 016-1.5A3.2 3.2 0 0116 8c0 4.4-6 8-6 8z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/>',
  mask:'<path d="M3 8c3-1 4-2 7-2s4 1 7 2v2c0 4-4 6-7 6s-7-2-7-6z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M7 10h6M7 12.5h6" stroke="currentColor" stroke-width="1.2"/>',
  window:'<rect x="4" y="3" width="12" height="14" rx="1.5" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M10 3v14M4 10h12" stroke="currentColor" stroke-width="1.5"/>',
  home:'<path d="M3.5 9.5L10 4l6.5 5.5V16a1 1 0 01-1 1h-11a1 1 0 01-1-1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 17v-4h4v4" fill="none" stroke="currentColor" stroke-width="1.5"/>'
};
var CIG_SVG = '<svg viewBox="0 0 26 7"><rect x=".5" y=".5" width="18" height="6" rx="1" fill="#efe9df"/><rect x="18.5" y=".5" width="7" height="6" rx="1" fill="#d98b3a"/><rect x="0" y="1.5" width="1.6" height="4" rx=".8" fill="#ff6a2b"/></svg>';
var lastPanelId = null, cigTimer = null;

function bestWindow(series){
  var best = 1e9, at = 13;
  for (var h=6; h<=19; h++){ var s = series[h]+series[h+1]+series[h+2]; if (s < best){ best = s; at = h; } }
  return at;
}
function renderPanel(){
  var id = state.selectedId;
  if (!id) return;
  var a = AREA[id], d = state.data[id], h = state.hour, aq = d.aqi[h], p = state.pollutant;
  $('dName').textContent = a.name;
  $('dCity').textContent = a.kind === 'city' ? 'Pakistan · city average' : a.city + ' · ' + (TYPES.filter(function(t){ return t[0]===a.type; })[0]||['', ''])[1];
  var big = p === 'aqi' ? aq : (p === 'pm25' ? Math.round(d.pm25[h]) : d.pm10[h]);
  var bc = catOf(big, p);
  $('dAqi').textContent = big; $('dAqi').style.color = bc.color === '#7e0023' ? '#d6336c' : (bc.color === '#8f3f97' ? '#b267c4' : bc.color);
  var arc = $('dialArc'); if (arc){ arc.style.strokeDashoffset = (100 - Math.min(100, aq/500*100*1.6)).toFixed(1); arc.style.stroke = catOf(aq).color; }
  $('dCat').textContent = bc.name; $('dCat').style.background = bc.color; $('dCat').style.color = lightText(bc.color) ? '#fff' : '#111';
  $('dPm').textContent = (p==='aqi' ? '' : 'AQI ' + aq + ' · ') + 'PM2.5 ' + d.pm25[h].toFixed(1) + ' · PM10 ' + d.pm10[h] + ' µg/m³';
  $('dHour').textContent = UNITS[p] + ' at ' + pad(h);

  // Cigarettes (animate only when a new area is opened)
  var cig = Math.round(avg(d.pm25)/22*10)/10;
  if (lastPanelId !== id){ animateCig(cig); } else { $('dCig').textContent = cig.toFixed(1); }

  // 24h chart (SVG bars coloured per hour)
  var W=316, H=110, top=8, bot=18, bw=W/24, max = Math.max.apply(null, d.aqi.concat([150])), bw0 = bestWindow(d.aqi);
  var svg = '<svg viewBox="0 0 '+W+' '+H+'" preserveAspectRatio="none">';
  svg += '<rect x="'+(bw0*bw)+'" y="0" width="'+(bw*3)+'" height="'+(H-bot+2)+'" rx="4" fill="#30d158" fill-opacity=".14"/>';
  d.aqi.forEach(function(v,i){
    var bh = Math.max(2, v/max*(H-top-bot)), cc = catOf(v).color;
    svg += '<rect x="'+(i*bw+1.5).toFixed(1)+'" y="'+(H-bot-bh).toFixed(1)+'" width="'+(bw-3).toFixed(1)+'" height="'+bh.toFixed(1)+'" rx="2" fill="'+cc+'" fill-opacity="'+(i===h?1:.6)+'"/>';
  });
  svg += '<line x1="'+(h*bw+bw/2)+'" x2="'+(h*bw+bw/2)+'" y1="0" y2="'+(H-bot)+'" stroke="#fff" stroke-opacity=".6" stroke-width="1" stroke-dasharray="2 2"/>';
  [0,6,12,18,23].forEach(function(t){ svg += '<text x="'+(t*bw+bw/2)+'" y="'+(H-4)+'" text-anchor="middle">'+pad(t)+'</text>'; });
  svg += '</svg>';
  $('dChart').innerHTML = svg;
  $('dBest').textContent = 'Best time to go out: ' + pad(bw0) + '–' + pad(bw0+3);

  // Advice
  $('dAdvice').innerHTML = ADVICE[catIndex(aq)].map(function(x){ return '<li><svg viewBox="0 0 20 20">'+ICON[x[0]]+'</svg><span>'+esc(x[1])+'</span></li>'; }).join('');

  // Compare
  var refId = a.city === 'Islamabad' ? 'lahore' : 'islamabad', ref = AREA[refId], rv = aqiAt(refId), diff = Math.round((aq - rv)/rv*100);
  var worse = diff > 0;
  $('dCompare').innerHTML = '<span class="cmp-arrow" style="background:'+(worse?'rgba(255,69,58,.18)':'rgba(48,209,88,.18)')+';color:'+(worse?'#ff453a':'#30d158')+'"><svg viewBox="0 0 20 20" width="14" height="14"><path d="'+(worse?'M10 15V5M5 10l5-5 5 5':'M10 5v10M5 10l5 5 5-5')+'" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg></span>'+
    '<span>vs '+esc(ref.name)+': <b>'+Math.abs(diff)+'% '+(worse?'worse':'better')+'</b><br><small style="color:var(--text-2)">'+esc(ref.name)+' is at AQI '+rv+' at '+pad(h)+'</small></span>';
  $('dSource').textContent = state.dataSource === 'live' ? (d.estimated ? 'Live · Open-Meteo city reading, neighborhood estimated' : 'Live · Open-Meteo (CAMS model)') : 'Sample data · Open-Meteo unreachable';
  lastPanelId = id;
}
function animateCig(target){
  clearInterval(cigTimer);
  var row = $('dCigRow'), n = Math.min(20, Math.ceil(target)), t0 = performance.now();
  row.innerHTML = new Array(n+1).join(CIG_SVG);
  var icons = row.children;
  if (window.Smog.reduced){ $('dCig').textContent = target.toFixed(1); for (var i=0;i<icons.length;i++) icons[i].classList.add('in'); return; }
  cigTimer = setInterval(function(){
    var k = Math.min(1, (performance.now()-t0)/1000), e = 1-Math.pow(1-k,3);
    $('dCig').textContent = (target*e).toFixed(1);
    for (var i=0;i<icons.length;i++) if (i < e*n) icons[i].classList.add('in');
    if (k >= 1) clearInterval(cigTimer);
  }, 30);
}
function select(id, fly){
  state.selectedId = id; lastPanelId = null;
  var a = AREA[id], insp = $('inspector');
  insp.hidden = false; insp.classList.remove('closing');
  setView('map');
  if (fly){
    var desk = window.innerWidth >= 900;
    if (a.kind === 'city' && a.hasHoods && state.zoom < 10) map.flyTo([a.lat, a.lng], a.zoomTo, { duration:1.4, easeLinearity:.25 });
    else {
      var z = Math.max(state.zoom, a.kind === 'hood' ? 12 : 10);
      // offset the centre so the marker isn't hidden behind the inspector
      var pt = map.project([a.lat,a.lng], z).add([desk ? 170 : 0, desk ? 0 : map.getSize().y*0.28]);
      map.flyTo(map.unproject(pt, z), z, { duration: map.getCenter().distanceTo([a.lat,a.lng]) > 50000 ? 1.4 : .6, easeLinearity:.25 });
    }
  }
  render();
}
function closePanel(){
  var insp = $('inspector'); if (insp.hidden) return;
  insp.classList.add('closing'); state.selectedId = null;
  setTimeout(function(){ if (!state.selectedId){ insp.hidden = true; insp.classList.remove('closing'); } }, 220);
  render();
}

// Click / hover a bar in the 24h chart to jump the time slider there
$('dChart').addEventListener('click', function(e){
  var r = this.getBoundingClientRect(), h = Math.max(0, Math.min(23, Math.floor((e.clientX - r.left)/r.width*24)));
  state.hour = h; render();
});
$('dChart').addEventListener('mousemove', function(e){
  var id = state.selectedId; if (!id) return;
  var r = this.getBoundingClientRect(), h = Math.max(0, Math.min(23, Math.floor((e.clientX - r.left)/r.width*24))), v = state.data[id].aqi[h];
  var tip = $('tip'); tip.textContent = pad(h) + ' · AQI ' + v + ' · ' + catOf(v).name + ' (click to jump)'; tip.hidden = false;
  tip.style.left = Math.min(window.innerWidth - 250, e.clientX + 12) + 'px'; tip.style.top = (e.clientY - 34) + 'px';
});
$('dChart').addEventListener('mouseleave', function(){ $('tip').hidden = true; });

// AQI dial: a ring gauge around the big number (0 to 500)
(function(){
  var big = document.querySelector('.big'), num = $('dAqi'), dial = document.createElement('div');
  dial.className = 'dial';
  dial.innerHTML = '<svg viewBox="0 0 120 120"><circle class="dial-track" cx="60" cy="60" r="52"/><circle class="dial-arc" id="dialArc" cx="60" cy="60" r="52" pathLength="100"/></svg>';
  big.insertBefore(dial, num); dial.appendChild(num);
})();

/* ---------- 9. Rankings ---------- */
function renderRankings(vis){
  if (state.view !== 'rankings') return;
  var ids = vis.slice();
  if (!ids.length) ids = CITIES.map(function(c){ return c.id; });
  var rows = ids.map(function(id){ return { id:id, v: aqiAt(id) }; }).sort(function(a,b){ return b.v - a.v; });
  var max = Math.max.apply(null, rows.map(function(r){ return r.v; }).concat([1]));
  var hoods = ids.some(function(id){ return AREA[id].kind === 'hood'; });
  $('rankScope').textContent = (hoods ? 'Neighborhoods' : 'Cities') + ' visible on the map · US AQI at ' + pad(state.hour);
  function li(r, i){ var a = AREA[r.id], c = catOf(r.v);
    return '<li data-id="'+r.id+'"><span class="n">'+(i+1)+'</span><span class="nm">'+esc(a.name)+(a.kind==='hood'?'<small>'+esc(a.city)+'</small>':'')+'</span><span class="pill" style="background:'+c.color+';color:'+(lightText(c.color)?'#fff':'#111')+'">'+r.v+'</span><span class="bar"><i style="width:'+(r.v/max*100).toFixed(1)+'%;background:'+c.color+';animation-delay:'+(i*30)+'ms"></i></span></li>'; }
  $('rankWorst').innerHTML = rows.slice(0,10).map(li).join('');
  $('rankBest').innerHTML = rows.slice().reverse().slice(0,10).map(li).join('');
}

/* ---------- 10. Roadmap ---------- */
var ROAD = [
  ['route','Cleaner route finder','Least-polluted path between two points, for walkers, cyclists and school vans.','Next'],
  ['sensor','Community sensor network','Low-cost PM2.5 sensors. Schools “adopt a sensor” and get street-level readings.','Next'],
  ['bell','Smog alerts for schools','Push and WhatsApp alerts to parents and principals before a bad morning.','Q1 2027'],
  ['globe','Pakistan vs the world','Compare Lahore with Delhi, Beijing and London on the same scale.','Q1 2027'],
  ['chart','Your lungs, monthly','A personal history of “cigarettes breathed” from where you live and work.','Q2 2027'],
  ['building','City dashboard for EPA','Hot-spot detection for brick kilns and industry, for Punjab and Sindh EPA teams.','Q2 2027']
];
var RICON = {
  route:'<circle cx="6" cy="18" r="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><circle cx="22" cy="8" r="2.5" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M8.5 18H18a3 3 0 000-6h-8a3 3 0 010-6h9.5" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  sensor:'<circle cx="14" cy="15" r="2.5" fill="currentColor"/><path d="M9 20a7 7 0 010-10M19 10a7 7 0 010 10M6 23a11 11 0 010-16M22 7a11 11 0 010 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/>',
  bell:'<path d="M8 19V13a6 6 0 0112 0v6l2 2H6zM12 23a2 2 0 004 0" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>',
  globe:'<circle cx="14" cy="14" r="9" fill="none" stroke="currentColor" stroke-width="1.6"/><path d="M5 14h18M14 5c3 3 3 15 0 18M14 5c-3 3-3 15 0 18" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  chart:'<path d="M5 22h18M8 18v-5M13 18V8M18 18v-8" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>',
  building:'<path d="M6 23V9l6-3v17M12 23V12l10 3v8M4 23h20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/>'
};
$('road').innerHTML = ROAD.map(function(r,i){ return '<div class="card" style="animation-delay:'+(i*50)+'ms"><svg viewBox="0 0 28 28">'+RICON[r[0]]+'</svg><h3>'+esc(r[1])+'</h3><p>'+esc(r[2])+'</p><span class="badge'+(r[3]==='Next'?'':' q')+'">Coming soon · '+esc(r[3])+'</span></div>'; }).join('');

/* ---------- 11. Sidebar (filters) ---------- */
var CHECK = '<span class="check"><svg viewBox="0 0 10 10"><path d="M2 5.2l2 2 4-4.4" fill="none" stroke="#fff" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
function renderSidebar(){
  var p = state.pollutant;
  $('cats').innerHTML = CATS.map(function(c,i){ var r = c[p];
    return '<li data-i="'+i+'" class="'+(state.filters.cats[i]?'':'off')+'" role="checkbox" aria-checked="'+state.filters.cats[i]+'" tabindex="0">'+CHECK+'<span class="dot" style="background:'+c.color+'"></span><span class="lbl" title="'+esc(c.name)+'">'+esc(c.short||c.name)+'</span><span class="rng">'+r[0]+(i===5?'+':'–'+r[1])+'</span></li>'; }).join('');
  $('types').innerHTML = TYPES.map(function(t){
    return '<li data-t="'+t[0]+'" class="'+(state.filters.types[t[0]]?'':'off')+'" role="checkbox" aria-checked="'+state.filters.types[t[0]]+'" tabindex="0">'+CHECK+'<span class="lbl">'+esc(t[1])+'</span></li>'; }).join('');
  Array.prototype.forEach.call($('pollutant').children, function(b){ b.classList.toggle('on', b.dataset.p === p); });
  $('smogToggle').checked = state.filters.smog;
  $('legend').innerHTML = CATS.map(function(c){ var r = c[p]; return '<span style="background:'+c.color+'" class="'+(lightText(c.color)?'lt':'')+'" title="'+esc(c.name)+'">'+r[0]+(c.key==='haz'?'+':'')+'</span>'; }).join('');
}
$('cats').addEventListener('click', function(e){ var li = e.target.closest('li'); if (!li) return; var i = +li.dataset.i; state.filters.cats[i] = !state.filters.cats[i]; saveFilters(); render(); });
$('types').addEventListener('click', function(e){ var li = e.target.closest('li'); if (!li) return; var t = li.dataset.t; state.filters.types[t] = !state.filters.types[t]; saveFilters(); render(); });
['cats','types'].forEach(function(id){ $(id).addEventListener('keydown', function(e){ if (e.key===' '||e.key==='Enter'){ e.preventDefault(); e.stopPropagation(); e.target.click(); } }); });
$('pollutant').addEventListener('click', function(e){ var b = e.target.closest('button'); if (!b) return; state.pollutant = b.dataset.p; saveFilters(); render(); toast('Showing ' + UNITS[state.pollutant]); });
$('smogToggle').addEventListener('change', function(){ state.filters.smog = this.checked; smog.setEnabled(this.checked); saveFilters(); toast('Smog effect ' + (this.checked ? 'on' : 'off')); });
function resetFilters(){ state.filters = JSON.parse(JSON.stringify(DEFAULT_FILTERS)); state.pollutant = 'aqi'; smog.setEnabled(true); saveFilters(); render(); toast('Filters reset'); }
$('resetFilters').addEventListener('click', resetFilters);
$('emptyReset').addEventListener('click', resetFilters);
smog.setEnabled(state.filters.smog);

/* ---------- 12. Views / tabs ---------- */
function setView(v){
  state.view = v;
  Array.prototype.forEach.call($('tabs').children, function(b){ b.classList.toggle('on', b.dataset.view === v); });
  ['map','rankings','roadmap'].forEach(function(x){ $('view-'+x).classList.toggle('on', x === v); });
  if (v === 'map') setTimeout(function(){ map.invalidateSize(); }, 0);
}
$('tabs').addEventListener('click', function(e){ var b = e.target.closest('button'); if (b) { setView(b.dataset.view); render(); } });
['rankWorst','rankBest'].forEach(function(id){ $(id).addEventListener('click', function(e){ var li = e.target.closest('li'); if (li) select(li.dataset.id, true); }); });

/* ---------- 13. Time slider ---------- */
var playTimer = null;
$('hour').addEventListener('input', function(){ state.hour = +this.value; render(); });
function togglePlay(){
  var b = $('play');
  if (playTimer){ clearInterval(playTimer); playTimer = null; b.classList.remove('on'); b.setAttribute('aria-label','Play'); return; }
  b.classList.add('on'); b.setAttribute('aria-label','Pause');
  playTimer = setInterval(function(){ state.hour = (state.hour + 1) % 24; render(); }, 600);
}
$('play').addEventListener('click', togglePlay);

/* ---------- 14. Search ---------- */
var INDEX = Object.keys(AREA).map(function(id){ var a = AREA[id]; return { id:id, label:a.name, sub: a.kind==='city' ? 'City' : a.city, key:(a.name+' '+a.city).toLowerCase() }; });
var sel = -1, matches = [];
function doSearch(q){
  q = q.trim().toLowerCase(); var ul = $('results');
  if (!q){ ul.hidden = true; matches = []; return; }
  matches = INDEX.filter(function(x){ return x.key.indexOf(q) >= 0; }).sort(function(a,b){ return ((a.label.toLowerCase().indexOf(q)===0?0:2)+(a.sub==='City'?0:1)) - ((b.label.toLowerCase().indexOf(q)===0?0:2)+(b.sub==='City'?0:1)); }).slice(0,8);
  sel = matches.length ? 0 : -1;
  ul.innerHTML = matches.length ? matches.map(function(m,i){ return '<li role="option" data-id="'+m.id+'" class="'+(i===sel?'active':'')+'"><span class="dot" style="background:'+catOf(aqiAt(m.id)).color+'"></span>'+esc(m.label)+'<small>'+esc(m.sub)+'</small></li>'; }).join('') : '<li class="none">No area found. Try a city name.</li>';
  ul.hidden = false;
}
function pick(id){ $('search').value = ''; $('results').hidden = true; $('search').blur(); select(id, true); }
$('search').addEventListener('input', function(){ doSearch(this.value); });
$('search').addEventListener('keydown', function(e){
  var items = $('results').querySelectorAll('li[data-id]');
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp'){ e.preventDefault(); if (!items.length) return; sel = (sel + (e.key==='ArrowDown'?1:-1) + items.length) % items.length; Array.prototype.forEach.call(items, function(li,i){ li.classList.toggle('active', i===sel); }); }
  else if (e.key === 'Enter'){ if (matches[sel]) pick(matches[sel].id); }
  else if (e.key === 'Escape'){ this.value=''; $('results').hidden = true; this.blur(); }
});
$('results').addEventListener('mousedown', function(e){ var li = e.target.closest('li[data-id]'); if (li){ e.preventDefault(); pick(li.dataset.id); } });
$('search').addEventListener('blur', function(){ setTimeout(function(){ $('results').hidden = true; }, 100); });

/* ---------- 15. Window chrome, sheets, keyboard ---------- */
$('dClose').addEventListener('click', closePanel);
$('tlClose').addEventListener('click', closePanel);
function resetView(){ closePanel(); setView('map'); map.flyTo([30.0, 69.6], 5.5, { duration:1.2 }); }
$('tlMin').addEventListener('click', resetView);
$('tlMax').addEventListener('click', function(){ if (!document.fullscreenElement){ if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function(){}); } else document.exitFullscreen(); });
$('sidebarToggle').addEventListener('click', function(){ $('window').classList.toggle('no-side'); setTimeout(function(){ map.invalidateSize(); smog.resize(); renderHourLabel(); }, 300); });
$('mobileFilters').addEventListener('click', function(e){ e.stopPropagation(); $('sidebar').classList.toggle('open'); });
map.on('click', function(){ $('sidebar').classList.remove('open'); });

var toastT;
function toast(msg){ var t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(function(){ t.classList.remove('on'); }, 1400); }

document.addEventListener('keydown', function(e){
  var mod = e.metaKey || e.ctrlKey, ae = document.activeElement || {}, typing = ae.tagName === 'INPUT' && ae.type !== 'range' && ae.type !== 'checkbox';
  if (!$('intro').classList.contains('out')){ if (e.key === 'Enter' || e.key === 'Escape' || e.key === ' '){ e.preventDefault(); closeIntro(); } return; }
  if (mod && e.key.toLowerCase() === 'k'){ e.preventDefault(); $('search').focus(); $('search').select(); return; }
  if (e.key === '/' && !typing){ e.preventDefault(); $('search').focus(); return; }
  if (mod && ['1','2','3'].indexOf(e.key) >= 0){ e.preventDefault(); setView(['map','rankings','roadmap'][+e.key-1]); render(); return; }
  if (mod && e.key === '0'){ e.preventDefault(); resetView(); return; }
  if (mod && e.key === '\\'){ e.preventDefault(); $('sidebarToggle').click(); return; }
  if (typing) return;
  if (e.key === ' '){ e.preventDefault(); togglePlay(); toast(playTimer ? 'Playing the day' : 'Paused'); }
  else if (e.key === 'ArrowRight' && ae.type !== 'range'){ state.hour = (state.hour+1)%24; render(); }
  else if (e.key === 'ArrowLeft' && ae.type !== 'range'){ state.hour = (state.hour+23)%24; render(); }
  else if (e.key === 'Escape'){ closePanel(); $('sidebar').classList.remove('open'); }
});
// Info tooltip
document.addEventListener('mouseover', function(e){ var t = e.target.closest && e.target.closest('[data-tip]'), tip = $('tip'); if (!t){ tip.hidden = true; return; } var r = t.getBoundingClientRect(); tip.textContent = t.dataset.tip; tip.hidden = false; tip.style.left = Math.max(8, Math.min(window.innerWidth-250, r.left-110)) + 'px'; tip.style.top = (r.bottom+6) + 'px'; });

/* ---------- 16. Map events ---------- */
map.on('move zoom', updateSmogSources);
map.on('zoomstart', function(){ smog.pulse(); });
map.on('zoomend moveend', function(){
  state.zoom = map.getZoom(); render();
  if (state.zoom >= 9){ var b = map.getBounds(); loadLiveHoods(CITIES.filter(function(c){ return c.hasHoods && b.contains([c.lat,c.lng]); }).map(function(c){ return c.id; })); }
});
window.addEventListener('resize', function(){ renderHourLabel(); });

/* ---------- 17. Intro ---------- */
var introSmog = window.Smog.create($('introSmog'), document.createElement('div')); introSmog.setAqi(240); introSmog.cur = 240;
function closeIntro(){ $('intro').classList.add('out'); setTimeout(function(){ $('intro').hidden = true; introSmog.enabled = false; }, 520); }
$('introGo').addEventListener('click', closeIntro);

/* ---------- 18. Boot ---------- */
state.zoom = map.getZoom();
render();
loadLiveCities().then(function(){
  $('loading').classList.add('done');
  render();
  if (state.dataSource === 'sample') toast('Offline: showing sample data');
});
})();
