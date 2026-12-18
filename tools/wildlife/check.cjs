const {chromium}=require("C:/Users/macie/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
const fs=require('node:fs');
const [mode='tour', type='wide', look='day', ...keys]=process.argv.slice(2);
const touch=type==='phone', dir='work/wildlife/';
fs.mkdirSync(dir,{recursive:true});
(async()=>{
 const b=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe", headless:true,args:['--enable-unsafe-webgpu','--enable-gpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-first-run']});
 try{
 const p=await b.newPage({viewport:touch?{width:412,height:860}:{width:960,height:600},deviceScaleFactor:1,hasTouch:touch});
 let errors=0;
 p.on('response',r=>{if(r.status()>=400&&!r.url().includes('favicon')) console.log(r.status(),r.url())});
 p.on('pageerror',e=>{if(errors++<6)console.log('ERROR',e.message.slice(0,800))});
 p.on('console',m=>{if((m.type()==='error'|| /validation error|shader compilation|Invalid Shader|TSL:|animal model failed/.test(m.text()))&&errors++<6)console.log(m.text().slice(0,1050))});
 await p.route('**/favicon.ico',r=>r.fulfill({status:204}));
 const go=url=>p.goto('http://localhost:5310/'+url,{waitUntil:'domcontentloaded',timeout:90000});
 const shot=async k=>p.screenshot({type:'jpeg',quality:90,path:dir+[mode,type,look,k].join('-')+'.jpg'});
 const frames=n=>p.evaluate(n=>new Promise(resolve=>{let f=0,t=performance.now();function tick(){if(++f<=n)requestAnimationFrame(tick);else resolve(Math.round(n*1000/(performance.now()-t)))}requestAnimationFrame(tick)}),n);
 await go('?place=plain&look='+look);
 console.log(await p.evaluate(async()=>{const g=await navigator.gpu?.requestAdapter();return g?.info&&[g.info.vendor,g.info.architecture,g.info.description]}));
 await p.waitForFunction(()=>window.__savanna?.animals.ready&&window.__renderer?.info.render.frameCalls>0,null,{timeout:90000});
 console.log(await p.evaluate(()=>{
 const {trees,animals,heightJ}=__savanna;
 const nearest=(x,z)=>trees.solids.filter(s=>!s.rock).map(s=>[s.x,s.z,s.r,Math.hypot(s.x-x,s.z-z)]).sort((a,b)=>a[3]-b[3]).slice(0,4);
 const info=Object.fromEntries(animals.list.filter(a=>a.home.safari).map(a=>[a.kind,[a.m.height,a.m.length,a.m.width,a.m.stride,a.rate,...a.m.offset.toArray()].map(n=>+n.toFixed(3)).join(' ')+ ' '+a.feet.length+' feet']));
 return [animals.count,nearest(319,-332),nearest(228,-1550),info];
 }));
 if(mode==='profile'){
 await p.evaluate(()=>__savanna.player.place(271,-335,__savanna.heightJ(271,-335)+2,Math.atan2(6,-5),0,'fly'));
 await frames(40);await shot('tree');
 console.log('PROFILE',await p.evaluate(async()=>{
 const {scene,heightJ}=__savanna;
 const T=await import('/node_modules/three/build/three.webgpu.js');
 let profile=[];
 for(let m of scene.children.filter(o=>o.isInstancedMesh&&o.visible&&o.name.startsWith('bao'))){
 for(let i=0;i<m.count;i++){
 let M=m.matrixWorld.clone();m.getMatrixAt(i,M);
 if(Math.abs(M.elements[12]-265)>.05)continue;
 const obj=new T.Mesh(m.geometry,new T.MeshBasicMaterial({side:T.DoubleSide}));obj.matrixAutoUpdate=false;obj.matrix.copy(M);obj.updateMatrixWorld(true);
 let y=heightJ(265,-330);
 for(let th of [0,0.8,1.57,2.3,3.14,3.95,4.71,5.5]){
 const dx=Math.sin(th),dz=Math.cos(th);
 let row=[];for(let h=.15;h<4.3;h+=.25){
 let ray=new T.Raycaster(new T.Vector3(265+dx*7,y+h,-330+dz*7),new T.Vector3(-dx,0,-dz));
 row.push(+(7-ray.intersectObject(obj)[0]?.distance).toFixed(3))}
 profile.push([m.name,th,y,+heightJ(265+dx*2.5,-330+dz*2.5).toFixed(3),row.join(' ')]);
 }}}
 return JSON.stringify(profile);
 }));
 }
 if(mode==='tour'){
 const points=await p.evaluate(async()=>{const {SAFARI_SIGHTINGS}=await import('/src/world/stage.js');document.getElementById('safariBtn').click();return SAFARI_SIGHTINGS});
 await p.waitForFunction(()=>window.__savanna.rally.car&&document.body.classList.contains('rsafari'));
 for(const [k,x,z] of points){
 if(keys.length&&!keys.includes(k))continue;
 await p.evaluate(async([x,z])=>{
 const {rally:r,SAFARI}=__savanna,{placeOnTrack}=await import(performance.getEntriesByType('resource').find(e=>e.name.includes('/src/rally/car.js')).name);
 await r.start();const s=SAFARI.trackAt(x,z).s;
 r.safari.stop=0;r.safari.hold=false;r.safari.quiet=56;r.safari.encounter=null;r.safari.herds.clear();
 placeOnTrack(r.car,Math.round((s-13)/SAFARI.ds));
 },[x,z]);
 await p.waitForFunction(k=>__savanna.rally.safari.met.has(k),k,{timeout:9500}).catch(async()=>{await shot('oops');console.log('debug',await p.evaluate(()=>{let {rally:r,SAFARI}=__savanna;return [r.car.x,r.car.z,r.car.ti*SAFARI.ds,r.car.vf,r.car.far,r.safari.quiet,r.safari.encounter,[...r.safari.met],document.body.className,performance.getEntriesByType('resource').map(e=>e.name).filter(s=>s.includes('/car.js'))]}))});
 await p.waitForTimeout(2600);
 const get=()=>p.evaluate(()=>{let a=__savanna.rally.safari.watch;if(!a)return 'none';return [a.kind,a.state,a.cur?.getClip().name,+a.cur?.time.toFixed(2),a.yaw.toFixed(2),a.body.position.toArray().map(x=>+x.toFixed(2)),__savanna.animals.drawn]});
 let first=await get();await shot(k);
 console.log(k,first,'fps',await frames(32),await get());
 }
 }
 console.log({errors});
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})