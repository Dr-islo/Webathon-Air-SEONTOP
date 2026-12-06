// ---- Cities and neighborhoods (approximate real coordinates) ----
// type: residential | industrial | commercial | old-city | green
window.AREAS = [
  { id:"lahore", name:"Lahore", lat:31.5204, lng:74.3587, zoomTo:11, baselineAqi:235, neighborhoods:[
    { id:"lhr-gulberg", name:"Gulberg", lat:31.5161, lng:74.3487, type:"commercial" },
    { id:"lhr-dha", name:"DHA", lat:31.4730, lng:74.4110, type:"residential" },
    { id:"lhr-johar", name:"Johar Town", lat:31.4697, lng:74.2728, type:"residential" },
    { id:"lhr-model", name:"Model Town", lat:31.4834, lng:74.3260, type:"green" },
    { id:"lhr-walled", name:"Walled City", lat:31.5820, lng:74.3150, type:"old-city" },
    { id:"lhr-shahdara", name:"Shahdara", lat:31.6140, lng:74.2850, type:"industrial" },
    { id:"lhr-township", name:"Township", lat:31.4500, lng:74.3100, type:"industrial" },
    { id:"lhr-cantt", name:"Cantt", lat:31.5150, lng:74.3900, type:"green" },
    { id:"lhr-bahria", name:"Bahria Town", lat:31.3690, lng:74.1830, type:"residential" },
    { id:"lhr-raiwind", name:"Raiwind Road", lat:31.4100, lng:74.2500, type:"industrial" },
    { id:"lhr-anarkali", name:"Anarkali", lat:31.5680, lng:74.3110, type:"commercial" } ]},
  { id:"karachi", name:"Karachi", lat:24.8607, lng:67.0011, zoomTo:11, baselineAqi:128, neighborhoods:[
    { id:"khi-clifton", name:"Clifton", lat:24.8138, lng:67.0300, type:"green" },
    { id:"khi-saddar", name:"Saddar", lat:24.8556, lng:67.0273, type:"old-city" },
    { id:"khi-korangi", name:"Korangi", lat:24.8310, lng:67.1290, type:"industrial" },
    { id:"khi-gulshan", name:"Gulshan-e-Iqbal", lat:24.9200, lng:67.0950, type:"residential" },
    { id:"khi-nnazim", name:"North Nazimabad", lat:24.9420, lng:67.0350, type:"residential" },
    { id:"khi-site", name:"SITE Area", lat:24.8970, lng:66.9900, type:"industrial" },
    { id:"khi-malir", name:"Malir", lat:24.8930, lng:67.2000, type:"residential" },
    { id:"khi-dha", name:"DHA Karachi", lat:24.7950, lng:67.0650, type:"green" } ]},
  { id:"islamabad", name:"Islamabad", lat:33.6844, lng:73.0479, zoomTo:12, baselineAqi:112, neighborhoods:[
    { id:"isb-f7", name:"F-7", lat:33.7210, lng:73.0560, type:"green" },
    { id:"isb-g9", name:"G-9", lat:33.6930, lng:73.0300, type:"residential" },
    { id:"isb-i8", name:"I-8", lat:33.6690, lng:73.0750, type:"residential" },
    { id:"isb-e11", name:"E-11", lat:33.6990, lng:72.9800, type:"residential" },
    { id:"isb-blue", name:"Blue Area", lat:33.7110, lng:73.0650, type:"commercial" },
    { id:"isb-i9", name:"I-9 Industrial", lat:33.6560, lng:73.0480, type:"industrial" } ]},
  { id:"rawalpindi", name:"Rawalpindi", lat:33.5651, lng:73.0169, zoomTo:12, baselineAqi:150, neighborhoods:[
    { id:"rwp-saddar", name:"Saddar", lat:33.5950, lng:73.0530, type:"commercial" },
    { id:"rwp-satellite", name:"Satellite Town", lat:33.6370, lng:73.0700, type:"residential" },
    { id:"rwp-raja", name:"Raja Bazaar", lat:33.6170, lng:73.0670, type:"old-city" } ]},
  { id:"faisalabad", name:"Faisalabad", lat:31.4504, lng:73.1350, zoomTo:12, baselineAqi:225, neighborhoods:[
    { id:"fsd-dground", name:"D Ground", lat:31.4180, lng:73.0790, type:"commercial" },
    { id:"fsd-madina", name:"Madina Town", lat:31.4020, lng:73.1050, type:"residential" },
    { id:"fsd-industrial", name:"Industrial Estate", lat:31.4600, lng:73.1700, type:"industrial" } ]},
  { id:"multan", name:"Multan", lat:30.1575, lng:71.5249, zoomTo:12, baselineAqi:185, neighborhoods:[
    { id:"mul-cantt", name:"Cantt", lat:30.1800, lng:71.4500, type:"green" },
    { id:"mul-gulgasht", name:"Gulgasht", lat:30.2200, lng:71.4800, type:"residential" },
    { id:"mul-old", name:"Old City", lat:30.1980, lng:71.4750, type:"old-city" } ]},
  { id:"peshawar", name:"Peshawar", lat:34.0151, lng:71.5249, zoomTo:12, baselineAqi:170, neighborhoods:[
    { id:"psh-hayatabad", name:"Hayatabad", lat:33.9900, lng:71.4400, type:"residential" },
    { id:"psh-saddar", name:"Saddar", lat:34.0000, lng:71.5400, type:"commercial" },
    { id:"psh-old", name:"Old City", lat:34.0120, lng:71.5700, type:"old-city" } ]},
  { id:"quetta", name:"Quetta", lat:30.1798, lng:66.9750, zoomTo:12, baselineAqi:68, neighborhoods:[
    { id:"qta-cantt", name:"Cantt", lat:30.2050, lng:67.0050, type:"green" },
    { id:"qta-jinnah", name:"Jinnah Road", lat:30.1900, lng:67.0100, type:"commercial" } ]},
  { id:"gujranwala", name:"Gujranwala", lat:32.1877, lng:74.1945, zoomTo:12, baselineAqi:205, neighborhoods:[
    { id:"grw-satellite", name:"Satellite Town", lat:32.1700, lng:74.1900, type:"residential" },
    { id:"grw-gt", name:"GT Road Industrial", lat:32.2050, lng:74.2050, type:"industrial" } ]},
  { id:"sialkot", name:"Sialkot", lat:32.4945, lng:74.5229, zoomTo:12, baselineAqi:170, neighborhoods:[
    { id:"skt-cantt", name:"Cantt", lat:32.5050, lng:74.5400, type:"green" },
    { id:"skt-small", name:"Small Industries", lat:32.4800, lng:74.5000, type:"industrial" } ]},
  { id:"hyderabad", name:"Hyderabad", lat:25.3960, lng:68.3578, zoomTo:12, baselineAqi:140, neighborhoods:[
    { id:"hyd-latifabad", name:"Latifabad", lat:25.3700, lng:68.3600, type:"residential" },
    { id:"hyd-site", name:"SITE Hyderabad", lat:25.4100, lng:68.3300, type:"industrial" } ]},
  { id:"sukkur", name:"Sukkur", lat:27.7052, lng:68.8574, zoomTo:12, baselineAqi:120, neighborhoods:[
    { id:"suk-military", name:"Military Road", lat:27.7100, lng:68.8500, type:"residential" },
    { id:"suk-old", name:"Old Sukkur", lat:27.6950, lng:68.8700, type:"old-city" } ]},
  { id:"bahawalpur", name:"Bahawalpur", lat:29.3956, lng:71.6836, zoomTo:12, baselineAqi:160, neighborhoods:[] },
  { id:"sargodha", name:"Sargodha", lat:32.0836, lng:72.6711, zoomTo:12, baselineAqi:175, neighborhoods:[] }
];
