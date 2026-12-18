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
 await p.routeWebSocket("**/*",()=>{});
 const go=url=>p.goto('http://localhost:5310/'+url,{waitUntil:'domcontentloaded',timeout:90000});
 const shot=async k=>p.screenshot({type:'jpeg',quality:90,path:dir+[mode,type,look,k].join('-')+'.jpg'});
 const frames=n=>p.evaluate(n=>new Promise(resolve=>{let f=0,t=performance.now();function tick(){if(++f<=n)requestAnimationFrame(tick);else resolve(Math.round(n*1000/(performance.now()-t)))}requestAnimationFrame(tick)}),n);

 const assert=require('node:assert/strict');
 const subjects=keys.length?keys:['flamingo','leopard','baboon'];
 for(const key of subjects) {
   if (mode === 'tour') {
     if (key === subjects[0]) {
       await go('?safari&look='+look);
       await p.waitForFunction(()=>window.__savanna?.animals.ready,null,{timeout:105000});
     }
     await p.evaluate(async k=>{
       const {rally:r,SAFARI}=__savanna;
       const {SAFARI_SIGHTINGS}=await import('/src/world/stage.js');
       // Use the module already bound to the Safari road, including Vite's version.
       const {placeOnTrack}=await import(performance.getEntriesByType('resource').find(e=>e.name.includes('/src/rally/car.js')).name);
       const [,x,z]=SAFARI_SIGHTINGS.find(point=>point[0]===k);
       await r.start();
       const s=SAFARI.trackAt(x,z).s;
       r.safari.quiet=56;
       placeOnTrack(r.car,Math.round((s-26)/SAFARI.ds));
     },key);
   } else await go('?safari='+key+'&look='+look);
   await p.waitForFunction(k=>window.__savanna?.rally.safari.watch?.kind===k,key,{timeout:105000});
   const info=()=>p.evaluate(()=>{
     const {rally:r,animals,camera,scene}=__savanna;
     const {watch:a,stop,eye,herds,motion:m}=r.safari;
     const list=animals.list.filter(b=>b.directed);
     const n=x=>+x.toFixed(3),vec=p=>p?.toArray().map(n);
     return {key:a?.kind,stop:n(stop),motion:!!m,tree:m?.tree,pos:vec(a?.body.position),aim:vec(m?.aim),
      cam:vec(camera.position),fov:n(camera.fov),herds:herds.size,actors:list.length,drawn:animals.drawn,
      wings:list.reduce((n,b)=>n+b.body.children.filter(o=>o.name==='flamingo-wing'&&o.visible&&o.children[0].visible).length,0),
      contacts:!!scene.getObjectByName('animal-contacts')?.visible,
      neck:vec(a?.body.getObjectByName('macaque_Head_bone')?.quaternion),
      track:a?.m.clips.run?.name??a?.m.clips.walk?.duration};
   });
   const first=await info(); console.log('arrival',first);assert(first.motion);
   const times=key==='baboon'?[3.65,8.65,10.45,15.45,17.45]:key==='flamingo'?[3.65,4.42,6.8]:[2.9,4.1,5.55,7.6];
   const seen=[];
   for(const age of times){
     await p.waitForFunction(at=>__savanna.rally.safari.stop<=at,first.stop-age,{timeout:50000});
     const state=await info();
     console.log(key,age,JSON.stringify(state));
     seen.push(state);
     await shot(key+'-'+age);
     if(mode==='tour'&&age===times[1]){
       const {width,height}=p.viewportSize();
       await p.mouse.move(width*.48,height*.54);
       await p.mouse.down();await p.mouse.move(width*.63,height*.49,{steps:6});await p.mouse.up();
       await p.mouse.wheel(0,-170);
       await frames(12);
       const after=await info();
       assert(Math.hypot(...after.cam.map((c,i)=>c-state.cam[i]))>.25);
       await shot(key+'-orbit');
     }
   }
   if(key==='flamingo'){
     assert.equal(seen[0].wings,2);assert.equal(seen.at(-1).wings,0);
   }else if(key==='baboon'){
     assert.equal(first.actors,2);assert.equal(seen[0].track,1.04);
     assert(seen[0].pos[0]>first.pos[0]+.7);
     assert(seen.at(-1).aim[1]>seen[1].aim[1]+.75);
     assert.notDeepEqual(seen[1].neck,seen[2].neck);
   }else{
     assert.equal(first.track,'Gallop');assert(seen[2].pos[0]>seen[0].pos[0]+9);
   }
   if(mode==='interrupt') {
     await p.keyboard.down('w');
     await p.waitForFunction(()=>__savanna.rally.safari.self,null,{timeout:5000});
     await p.keyboard.up('w');
     await p.waitForFunction(()=>!__savanna.rally.safari.motion,null,{timeout:12000});
   } else {
     await p.waitForFunction(()=>!__savanna.rally.safari.encounter,null,{timeout:45000});
   }
   await frames(3);
   const last=await info();
   console.log('exit',JSON.stringify(last));
   assert(!last.motion&&!last.actors&&!last.contacts&&!last.wings);
 }
 console.log({errors}); assert.equal(errors,0);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
