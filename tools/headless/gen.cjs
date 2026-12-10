const D = JSON.parse(require('fs').readFileSync('concepts.json'));
const T = [
 { k:'stage', name:'Savanna Loop', tag:'Built · current stage', col:'#e2572b', fmt:'Closed loop · 3 laps', diff:3,
   pitch:'The stage you can drive today. A full tour of the map: dunes, a beach blast, the creek ford, the south plain, the eastern ridge, down the wadi and across the salt pan.',
   feat:['5 kicker jumps (up to 2.1 m)','Creek ford with water spray','Every surface on one lap'], next:'Add split times at the ford and the pan so a lap reads as three sectors.' },
 { k:'coast', name:'Coast Sprint', tag:'Concept', col:'#2b8fd6', fmt:'Point to point · ~45 s', diff:2,
   pitch:'Flat out along the waterline from the north-west headland to the creek mouth. Soft sand pulls the car wide, and wet sand near the water grips better, so the fast line hugs the surf.',
   feat:['Grip changes with distance from the water','Splash through the creek mouth','Rock run-off at the headland'], next:'Needs a wet-sand band in SURF tied to the shore distance, and spray from the surf line.' },
 { k:'wadi', name:'Wadi Run', tag:'Concept', col:'#c9962b', fmt:'Point to point · downhill', diff:3,
   pitch:'Down the dry riverbed from the eastern hills to the lagoon. The banks work as natural berms; ride them to carry speed through the bends, or drop into deep sand.',
   feat:['Banked walls you can ride','Gentle 12 m descent','Ends in a splash into the lagoon'], next:'Widen the wadi floor and soften its banks so the berms are drivable.' },
 { k:'pan', name:'Salt Pan Super Special', tag:'Concept', col:'#7b62d1', fmt:'Short loop · 2 cars side by side', diff:1,
   pitch:'A short loop around the rim of the salt pan with a flat-out section across the crust. Two cars start on parallel lines and cross over half-way. Built for head-to-head races and quick laps.',
   feat:['Highest top speed on the map','Wide open, so slides are cheap','Good first track for new players'], next:'Needs a split start grid and a crossover bridge or junction.' },
 { k:'hill', name:'Ridge Hill Climb', tag:'Concept', col:'#2f9e6a', fmt:'Time attack · one run uphill', diff:5,
   pitch:'A tight climb up the eastern ridge, north of the kopje. Six hairpins in under 400 m on loose gravel, with drop-offs on the outside of each turn. Handbrake turns required.',
   feat:['6 hairpins, 13 m of climb','Drop-offs on the outside of turns','Shortest and hardest track'], next:'Carve switchbacks into the ridge and add a few boulders on the inside of the hairpins.' },
];
const lab = {gravel:'Gravel',sand:'Sand',wadi:'Wadi',water:'Water',pan:'Salt pan',rock:'Rock'};
const sc = {gravel:'#b08a55',sand:'#e8cf92',wadi:'#d4a960',water:'#3c9fd0',pan:'#ddd8c8',rock:'#8a5f45'};
const pathD = p => 'M'+p.map(q=>q.join(',')).join('L');
function prof(pr,col){ const L=pr[pr.length-1][0]; const W=260,H=54; const hs=pr.map(q=>q[1]); const lo=-1, hi=24;
  const pts=pr.map(([l,h])=>`${(l/L*W).toFixed(1)},${(H-(h-lo)/(hi-lo)*H).toFixed(1)}`).join(' ');
  return `<svg class="prof" viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,${H} ${pts} ${W},${H}" fill="${col}" opacity=".18"/><polyline points="${pts}" fill="none" stroke="${col}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;}
function mix(m){ const tot=Object.values(m).reduce((a,b)=>a+b,0); const e=Object.entries(m).sort((a,b)=>b[1]-a[1]);
  return `<div class="mix">${e.map(([s,d])=>`<span style="flex:${d};background:${sc[s]}" title="${lab[s]} ${Math.round(d/tot*100)}%"></span>`).join('')}</div><div class="mixl">${e.filter(([,d])=>d/tot>.04).map(([s,d])=>`<span><i style="background:${sc[s]}"></i>${lab[s]} ${Math.round(d/tot*100)}%</span>`).join('')}</div>`;}
const dots=n=>'<span class="diff" aria-label="difficulty '+n+' of 5">'+[1,2,3,4,5].map(i=>`<b class="${i<=n?'on':''}"></b>`).join('')+'</span>';
const routes=T.map(t=>{const d=D[t.k]; const p=d.path; const a=p[0], z=p[p.length-1];
  return `<g class="rt" data-k="${t.k}"><path d="${pathD(p)}${t.k==='stage'||t.k==='pan'?'Z':''}" stroke="#fff" stroke-width="5.5" fill="none" stroke-linejoin="round" opacity=".85"/><path d="${pathD(p)}${t.k==='stage'||t.k==='pan'?'Z':''}" stroke="${t.col}" stroke-width="3" fill="none" stroke-linejoin="round"/>`+
  (t.k==='stage'||t.k==='pan'?`<circle cx="${a[0]}" cy="${a[1]}" r="5" fill="${t.col}" stroke="#fff" stroke-width="2"/>`:`<circle cx="${a[0]}" cy="${a[1]}" r="5" fill="#fff" stroke="${t.col}" stroke-width="3"/><rect x="${z[0]-5}" y="${z[1]-5}" width="10" height="10" fill="${t.col}" stroke="#fff" stroke-width="2"/>`)+`</g>`;}).join('');
const jumps=D.jumps.map(([x,y])=>`<path d="M${x-5},${y+4}L${x},${y-5}L${x+5},${y+4}Z" fill="#fff" stroke="#222" stroke-width="1.2"/>`).join('');
const places=[['Lagoon',256+4,256+95],['Creek',256-55,256+140],['Wadi',256+150,256-20],['Salt pan',256+181,256-150],['Ridge',256+165,256+50],['Kopje',256+134,256+176],['Ocean',60,250],['Headland',60,110],['Dunes',150,90]];
const lbls=places.map(([n,x,y])=>`<text x="${x}" y="${y}" class="pl">${n}</text>`).join('');
const cards=T.map(t=>{const d=D[t.k]; return `<article class="card" data-k="${t.k}" tabindex="0" style="--c:${t.col}">
<header><h3>${t.name}</h3><span class="tag ${t.k==='stage'?'built':''}">${t.tag}</span></header>
<p class="fmt">${t.fmt}</p>
<dl><div><dt>Length</dt><dd>${(d.L/1000).toFixed(2)} km</dd></div><div><dt>Climb</dt><dd>${d.climb} m</dd></div><div><dt>Difficulty</dt><dd>${dots(t.diff)}</dd></div></dl>
<p>${t.pitch}</p>
${mix(d.mix)}
<div class="pw"><span>Elevation</span>${prof(d.prof,t.col)}</div>
<ul>${t.feat.map(f=>`<li>${f}</li>`).join('')}</ul>
<p class="next"><b>To build:</b> ${t.next}</p></article>`;}).join('\n');
const html=`<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="claude:search" content="Savanna Rally race track concept plan: current Savanna Loop stage plus Coast Sprint, Wadi Run, Salt Pan Super Special and Ridge Hill Climb concepts drawn on the real terrain map, with length, climb, surfaces and elevation.">
<title>Savanna Rally: track concepts</title>
<style>
/* Style plan: warm sand paper with ink text; each track owns one colour used on the map and its card.
   Map left, cards right on wide screens; stacked on narrow. Light by default, dark via prefers-color-scheme. */
:root{--bg:#f6f1e7;--fg:#2a2520;--mut:#6f665b;--card:#fffdf8;--ln:#e3d9c8;color-scheme:light dark}
@media(prefers-color-scheme:dark){:root{--bg:#1b1916;--fg:#ece6dc;--mut:#a39a8d;--card:#252220;--ln:#3a352f}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--fg);font:15px/1.5 system-ui,-apple-system,Segoe UI,sans-serif}
.wrap{max-width:1240px;margin:0 auto;padding:28px 20px 48px}
h1{font-size:28px;margin:0 0 4px;letter-spacing:-.01em}.sub{color:var(--mut);margin:0 0 22px;max-width:70ch}
.grid{display:grid;grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:24px;align-items:start}
@media(max-width:900px){.grid{grid-template-columns:1fr}}
.mapbox{position:sticky;top:16px}@media(max-width:900px){.mapbox{position:static}}
.map{width:100%;aspect-ratio:1;border-radius:10px;overflow:hidden;border:1px solid var(--ln);background:#7fb6c8}
.map svg{width:100%;height:100%;display:block}
.pl{font:600 11px system-ui;fill:#3d3328;paint-order:stroke;stroke:#fff8;stroke-width:3px;text-anchor:middle}
.rt{transition:opacity .2s}.map.f .rt{opacity:.18}.map.f .rt.on{opacity:1}
.legend{display:flex;flex-wrap:wrap;gap:6px;margin-top:10px}
.legend button{font:inherit;font-size:13px;border:1px solid var(--ln);background:var(--card);color:var(--fg);border-radius:20px;padding:4px 11px 4px 8px;cursor:pointer;display:flex;align-items:center;gap:6px}
.legend button i{width:12px;height:12px;border-radius:50%;background:var(--c)}.legend button[aria-pressed=true]{border-color:var(--c);box-shadow:inset 0 0 0 1px var(--c)}
.key{font-size:12px;color:var(--mut);margin-top:8px}
.cards{display:grid;gap:14px}
.card{background:var(--card);border:1px solid var(--ln);border-left:5px solid var(--c);border-radius:10px;padding:14px 16px;cursor:pointer;outline:none}
.card.on,.card:focus-visible{box-shadow:0 0 0 2px var(--c)}
.card header{display:flex;justify-content:space-between;align-items:baseline;gap:8px;flex-wrap:wrap}
.card h3{margin:0;font-size:18px}.tag{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--mut);border:1px solid var(--ln);border-radius:4px;padding:1px 6px}
.tag.built{color:#fff;background:var(--c);border-color:var(--c)}
.fmt{margin:2px 0 8px;color:var(--mut);font-size:13px}
dl{display:flex;gap:22px;margin:0 0 8px}dl div{display:flex;flex-direction:column}dt{font-size:11px;color:var(--mut);text-transform:uppercase;letter-spacing:.05em}dd{margin:0;font-weight:650;font-variant-numeric:tabular-nums}
.diff{display:inline-flex;gap:3px;vertical-align:middle}.diff b{width:9px;height:9px;border-radius:2px;background:var(--ln)}.diff b.on{background:var(--c)}
.card p{margin:6px 0}
.mix{display:flex;height:8px;border-radius:4px;overflow:hidden;margin:10px 0 4px}
.mixl{display:flex;flex-wrap:wrap;gap:4px 12px;font-size:12px;color:var(--mut)}.mixl i{display:inline-block;width:9px;height:9px;border-radius:2px;margin-right:4px;vertical-align:-1px}
.pw{margin:10px 0 2px}.pw span{font-size:11px;color:var(--mut);text-transform:uppercase;letter-spacing:.05em}.prof{width:100%;height:44px;display:block}
.card ul{margin:6px 0;padding-left:18px}.next{font-size:13px;color:var(--mut);border-top:1px dashed var(--ln);padding-top:8px;margin-top:8px!important}
section.road{margin-top:34px}section.road h2{font-size:20px;margin:0 0 10px}
table{border-collapse:collapse;width:100%;font-size:14px;background:var(--card);border:1px solid var(--ln);border-radius:10px;overflow:hidden}
th,td{text-align:left;padding:8px 12px;border-bottom:1px solid var(--ln);vertical-align:top}th{font-size:12px;color:var(--mut);text-transform:uppercase;letter-spacing:.05em}
tr:last-child td{border-bottom:0}.tw{overflow-x:auto}
</style></head><body><div class="wrap">
<h1>Savanna Rally: track concepts</h1>
<p class="sub">Five tracks on the 1 km Savanna map. All routes are drawn on the real terrain, and the lengths, climb and surface mix were measured from the game's own height and surface functions. The Savanna Loop is already in the game; the other four are proposals. Click a track to highlight it.</p>
<div class="grid"><div class="mapbox"><div class="map" id="map"><svg viewBox="0 0 512 512" role="img" aria-label="Map of the Savanna with five track routes">
<image href="${D.map}" width="512" height="512"/>${lbls}${routes}${jumps}</svg></div>
<div class="legend">${T.map(t=>`<button data-k="${t.k}" style="--c:${t.col}" aria-pressed="false"><i></i>${t.name}</button>`).join('')}</div>
<p class="key">● start (loops)&nbsp; ○ start&nbsp; ■ finish&nbsp; ▲ jump on the current stage. The map is 1 km across.</p></div>
<div class="cards">${cards}</div></div>
<section class="road"><h2>How they fit together</h2><div class="tw"><table>
<tr><th>Step</th><th>What</th><th>Why</th></tr>
<tr><td>1</td><td>Stage picker in the garage, with a best time per track and car</td><td>Lets every track share the same car, HUD and timing code. The current stage builder already takes a waypoint list, so each track is mostly data.</td></tr>
<tr><td>2</td><td>Salt Pan Super Special and Coast Sprint</td><td>Short, flat and easy to carve. A quick win, and good tracks for new players.</td></tr>
<tr><td>3</td><td>Wadi Run</td><td>Needs the wadi banks reshaped into berms; reuses the existing wadi surface.</td></tr>
<tr><td>4</td><td>Ridge Hill Climb</td><td>Most terrain work: switchbacks cut into the ridge.</td></tr>
<tr><td>5</td><td>Ghost car of your best run, and a championship of all five tracks</td><td>Gives each track replay value once they all exist.</td></tr>
</table></div></section>
</div><script>
const map=document.getElementById('map');let cur=null;
function sel(k){cur=cur===k?null:k;map.classList.toggle('f',!!cur);
document.querySelectorAll('.rt').forEach(e=>e.classList.toggle('on',e.dataset.k===cur));
document.querySelectorAll('.card').forEach(e=>e.classList.toggle('on',e.dataset.k===cur));
document.querySelectorAll('.legend button').forEach(e=>e.setAttribute('aria-pressed',e.dataset.k===cur));
if(cur){const r=document.querySelector('.rt[data-k="'+cur+'"]');r.parentNode.appendChild(r);}}
document.querySelectorAll('.card,.legend button').forEach(e=>{e.addEventListener('click',()=>sel(e.dataset.k));e.addEventListener('keydown',ev=>{if(ev.key==='Enter'&&e.tagName!=='BUTTON')sel(e.dataset.k)})});
</script></body></html>`;
require('fs').writeFileSync('plan/index.html',html);console.log(html.length);
