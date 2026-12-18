const {chromium}=require("C:/Users/macie/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules/playwright");
const fs=require("node:fs");
const [id, look='day', place='lion', mode='both']=process.argv.slice(2);
(async()=>{
 const b=await chromium.launch({executablePath:"C:/Program Files/Google/Chrome/Application/chrome.exe", headless:true, args:['--enable-unsafe-webgpu','--enable-gpu','--disable-background-timer-throttling','--disable-renderer-backgrounding','--no-first-run']});
 try{
 const p=await b.newPage({viewport:{width:412,height:860},deviceScaleFactor:1,hasTouch:true});
 let errors=0;
 p.on('response',r=>{if(r.status()>=400) console.log(r.status(),r.url())});p.on('pageerror',e=>{if(errors++<3)console.log('ERROR',e.message.slice(0,800))});
 p.on('console',m=>{if((m.type()==='error'|| /validation error|shader compilation|Invalid Shader|TSL:/.test(m.text()))&&errors++<4)console.log(m.text().slice(0,1050))});
 await p.route('**/favicon.ico',route=>route.fulfill({status:204}));await p.goto('http://127.0.0.1:5310/?look='+look+'&place=plain',{waitUntil:'domcontentloaded',timeout:90000});
 console.log(await p.evaluate(async()=>{const g=await navigator.gpu?.requestAdapter();return g?.info && [g.info.vendor,g.info.architecture,g.info.description]}));
 await p.waitForFunction(()=>window.__savanna?.animals.ready&&window.__renderer?.info.render.frameCalls>0,null,{timeout:90000}).catch(async e=>{console.log(await p.evaluate(()=>[document.body.innerText.slice(-240),window.__savanna?.animals.count,window.__renderer?.info.render.calls]));if(!await p.evaluate(()=>!!window.__savanna))throw e});
 const move=async where=>p.evaluate(async where=>{
  const {player,heightJ,animals}=window.__savanna;
  if(where==='plain'||where==='waterhole'||where==='sunset')return window.__goPlace(where);
  if(where==='fork'||where==='acacia'||where==='baobab'||where==='palm'||where==='small'||where==='wood'){
    const [x,z,dx,dz,eye,angle]={
     acacia:[820,-40,-19,21,3.6,.095],
     wood:[820,-40,-6.6,7.0,3.1,.09],
     fork:[650,-160,-6,9,4.1,.142],
     small:[-381,-340,-5,7.6,2.6,.035],
     baobab:[650,-160,-12,18,3.7,.178],
     palm:[-65,144,-10,10,3.3,.155]
    }[where];
    player.place(x+dx,z+dz,Math.max(heightJ(x+dx,z+dz),heightJ(x,z))+eye,Math.atan2(dx,dz),angle,'fly');
    return [x,z]
  }
  if(where==='salt'){
    const {landJ,PAN}=await import('/src/world/coast.js');
    const [x,z]=PAN;
    player.place(x+58,z+87,heightJ(x,z)+22,0.60,-0.19,'fly');
    const trees=window.__savanna.trees.solids.filter(s=>!s.rock&&Math.hypot(s.x-x,s.z-z)<118);
    return trees.map(t=>[+t.x.toFixed(1),+t.z.toFixed(1),+t.r.toFixed(2),+landJ(t.x,t.z).pan.toFixed(3)])
  }
  if(where==='run'||where==='stop'){
    document.getElementById('safariBtn').click();
    const r=window.__savanna.rally;
    if(where==='stop'){while(!r.car || !document.body.classList.contains('rsafari'))await new Promise(requestAnimationFrame);document.getElementById('rHold').click()}
    return [r.active, r.car?.x,r.car?.z];
  }
  if(where==='shore'||where==='rise'){
    let x=where==='shore'?396:493,z=where==='shore'?789:760;
    player.place(x,z,heightJ(x,z)+20,1.76,-.32,'fly');return [x,z]
  }
  if(where==='bird'){
    const a=animals.list.find(a=>a.kind==='ostrich'&&a.home.safari)||animals.list.find(a=>a.kind==='ostrich');
    if(!a)return 'no bird';
    const {x,z}=a.body.position;
    player.place(x+4,z+0.9,heightJ(x,z)+1.86,1.35,-.165,'fly');return [a.kind,x,z]
  }
  if(where==='pool'){
    const x=732,z=282;
    player.place(x,z,heightJ(x,z)+8.25,2.95,-0.39,'fly');return [x,z]
  }
  if(where==='crown'||where.startsWith('at:')){
    const d=where==='crown'?22.02:Number(where.slice(3)),x=820,z=-40;
    player.place(x,z+d,heightJ(x,z)+4.6,0,Math.atan2(9.8,d),'fly');return d;
  }
  if(where==='wide'){
   player.place(935,-842,heightJ(935,-842)+93,0.83,-.285,'fly');return [935,-842]
  }
  if(where==='herd'){
    const a=animals.list.find(o=>o.kind==='elephant_b' && o.home.safari);
    const {x,z}=a.body.position;
    player.place(x+10,z+6,heightJ(x+10,z+6)+7.1,1.00,-.44,'fly');return [x,z]
  }
  if(where==='pride'){
    const x=511.6924,z=-827.0238;
    player.place(x+5,z+2,heightJ(x+5,z+2)+4.65,1.14,-.625,'fly');return [x,z]
  }
  if(where==='shelter'){
    const {PLAIN_TREE}=await import('/src/world/coast.js');
    let [x,z]=PLAIN_TREE;
    player.place(x+12,z+14,heightJ(x+12,z+14)+6,Math.atan2(9,17),-.22,'fly');
    return [x,z]
  }
  if(where==='soil'){
    const {grassCoverAt}=await import('/src/world/grass.js');
    let best=Infinity,pair;for(let ix=-68;ix<=68;ix++)for(let iz=-68;iz<=68;iz++){
    const x=514+ix,z=-826+iz;
    if(grassCoverAt(x,z)>.33||grassCoverAt(x,z+3)>.34||grassCoverAt(x,z-6)<.6)continue;
    const score=ix*ix+iz*iz;if(score<best){best=score;pair=[x,z]}
    }
    const [x,z]=pair??[528,-826];
    player.place(x,z+5,heightJ(x,z+5)+2.65,0,-.39,'fly');
    return [x,z,best]
  }
  const a=animals.list.find(a=>a.home?.kind===where||a.kind===where||(where==='lion'&&Math.hypot(a.body.position.x-514,a.body.position.z+826)<8));
  const x=a?.body.position.x??514,z=a?.body.position.z??-826, d=where==='lion'?6.8:9;
  const xx=x-d*.66,zz=z+d*.75;
  player.place(xx,zz,Math.max(heightJ(xx,zz),heightJ(x,z))+4.45,Math.atan2(xx-x,zz-z),-.5,'fly');
  return [x,z,a?.kind,a?.home?.kind,animals.count]
 },where);
 console.log(await move(place));
 const frames=async n=>p.evaluate(n=>new Promise(resolve=>{let t=[];function tick(x){t.push(performance.now());if(t.length<=n)requestAnimationFrame(tick);else resolve(t.slice(1).map((v,i)=>v-t[i]))}requestAnimationFrame(tick)}),n);
 await frames(place==='run'||place==='stop'?105:24);
 if(place==='run'||place==='stop'){
   console.log(await p.evaluate(()=>{const {rally,camera,heightJ}=window.__savanna,c=rally.car;return [c.x,c.z,c.y-heightJ(c.x,c.z),c.size,c.ti,c.h,camera.position.toArray(),Object.keys(c).filter(k=>/heel|tyre|axle|lift|air|base|ground/i.test(k))]}));
   if(mode==='drive')await p.screenshot({path:'.rally-'+id+'-first.png'});
 }
 if(mode==='visuals'){
    await p.locator('#rCog').tap(); await p.locator('#rPVis').tap(); await frames(12);
 }
 const arrive=async angle=>{
   await p.evaluate(async()=>{
     const {rally,SAFARI}=window.__savanna,{placeOnTrack}=await import('/src/rally/car.js');
     await rally.start();
     const s=SAFARI.trackAt(40,762).s;
     placeOnTrack(rally.car,Math.round((s-13)/SAFARI.ds));
     rally.safari.quiet=56;
   });
   await frames(14);
   if(angle==='orbit'){
     await p.mouse.move(365,235);await p.mouse.down();await p.mouse.move(38,306,{steps:8});await p.mouse.up();
   }else if(angle==='manual'){
     await p.locator('#rSelf').tap();await p.keyboard.down('w');
   }else if(angle!=='guided')await p.locator('#rCamQ').tap();
   await p.waitForFunction(()=>window.__savanna.rally.safari.met.has('ostrich'),null,{timeout:35000});
   await frames(120);
   if(angle!=='manual')await p.evaluate(()=>{if(!window.__savanna.rally.safari.hold)document.getElementById('rHold').click()});
   else {console.log('self moving',await p.evaluate(()=>[window.__savanna.rally.safari.self,window.__savanna.rally.car.vf,window.__savanna.rally.safari.stop]));await p.keyboard.up('w')}
   console.log(angle,await p.evaluate(()=>{
      const {rally,camera}=window.__savanna,a=rally.safari.watch;
      if(!a)return 'no target';
      const spot=a.body.position.clone();spot.y+=a.m.height*.5;
      return [a.kind,spot.project(camera).toArray().slice(0,2).map(x=>+x.toFixed(3)),Math.round(camera.fov)];
   }));
 };
 if(mode==='sight'||mode==='angles')await arrive('orbit');
 if(mode==='guided')await arrive('guided');
 const f=(await frames(180)).sort((a,b)=>a-b);
 console.log('phone trimmed fps',Math.round(150000/f.slice(15,165).reduce((a,b)=>a+b,0)*10)/10,'p50',f[90].toFixed(1),'p90',f[162].toFixed(1));
 if(mode==='sight'||mode==='guided'){
  console.log('stop details',await p.evaluate(async()=>{const {rally,grass,camera}=window.__savanna,r=window.__renderer.info.render;return [r.frameCalls,r.triangles,rally.parkedAtSighting,Math.hypot(rally.car.vx,rally.car.vz),camera.position.toArray(),Object.keys(grass)]}));
  for(let k=0;k<2;k++){
    const f2=(await frames(150)).sort((a,b)=>a-b);
    console.log('repeat',Math.round(1300000/f2.slice(10,140).reduce((a,b)=>a+b,0))/10, f2[75]);
  }
 }
 await p.screenshot({path:'.rally-'+id+'-phone.png',timeout:35000});
 if(mode==='drive'){
    for(let j=1;j<=2;j++){
      await frames(100);
      console.log(await p.evaluate(()=>{const {x,z}=window.__savanna.rally.car;return [x,z]}));
      await p.screenshot({path:'.rally-'+id+'-advance'+j+'.png'});
    }
 }
 if(mode!=='phone'){
 await p.setViewportSize({width:1280,height:720});await frames(55);
 await p.screenshot({path:'.rally-'+id+'-pc.png',timeout:35000});
 }
 if(mode==='drive'){
   await p.evaluate(()=>document.getElementById('flyBtn')?.click());
   if(!await p.evaluate(()=>window.__savanna.rally.active)){
      await move('rise');await frames(50);await p.screenshot({path:'.rally-'+id+'-high.png'});
   }
 }
 if(mode==='angles'){
   await p.setViewportSize({width:860,height:396});await frames(35);
   await p.screenshot({path:'.rally-'+id+'-land.png'});
   for(const a of ['chase','driver','overhead']){
     await arrive(a);await p.screenshot({path:'.rally-'+id+'-'+a+'.png'});
   }
   await p.evaluate(()=>{document.getElementById('rHold').click();window.__savanna.rally.safari.stop=0;});
   await frames(175);await p.screenshot({path:'.rally-'+id+'-resume.png'});
   await arrive('manual'); await p.screenshot({path:'.rally-'+id+'-manual.png'});
 }
 if(mode==='canopy'){
   for (const [key,d] of [['far',76],['mid',52.6],['near',51.6],['branch',34],['before',22.02],['after',21.98]]){
     await move('at:'+d);await frames(14);
     console.log(d,await p.evaluate(()=>{
       const {scene,camera,heightJ}=window.__savanna,light=scene.children.find(x=>x.isDirectionalLight);
       const a=camera.position.clone().set(820,heightJ(820,-40)+14,-40).applyMatrix4(light.shadow.matrix);
       const hit=[];
       for(const m of scene.children.filter(o=>o.isInstancedMesh&&o.name.startsWith('acacia'))){
         for(let i=0;i<m.count;i++)if(Math.abs(m.instanceMatrix.array[i*16+12]-820)<.01)hit.push(m.name);
       }
       return [hit,...[a.x,a.y].map(x=>+((x*2048)%1).toFixed(4))];
     }));
     await p.screenshot({path:'.rally-'+id+'-'+key+'.png',clip:{x:265,y:92,width:750,height:425}});
   }
 }
 if(mode==='pool'){
    await p.setViewportSize({width:860,height:396});await frames(35);
    await p.screenshot({path:'.rally-'+id+'-land.png'});
 }
 if(mode==='visuals'){
   const report=async key=>{
     await frames(16);
     console.log(key,await p.evaluate(()=>{const m=document.querySelector('#rally .dlg:not([hidden]) > div');return m?[m.clientHeight,m.scrollHeight,m.clientWidth,m.scrollWidth,m.lastElementChild.getBoundingClientRect().bottom]:null;}));
     await p.screenshot({path:'.rally-'+id+'-'+key+'.png'});
   };
   await p.setViewportSize({width:860,height:396});await report('land');
   await p.locator('#rVDone').tap();await report('pause');
   await p.setViewportSize({width:650,height:306});await report('small');
   await p.locator('#rPVis').tap();await report('smallvis');
   await p.locator('#rVDone').tap();await p.locator('#rResume').tap();await p.locator('#rSelf').tap();
   await p.setViewportSize({width:860,height:396});await report('manual');
 }
 if(mode==='coast'){
   await move('shore');await frames(55);await p.screenshot({path:'.rally-'+id+'-shore.png'});
 }
 if(mode==='wood'){
    for (const where of ['fork','acacia','small']){
      await move(where);await frames(36);
      await p.screenshot({path:'.rally-'+id+'-'+where+'.png',timeout:35000})
    }
 }
 if(mode==='edge'){
   await p.evaluate(()=>window.__savanna.player.place(513,-844,window.__savanna.heightJ(513,-844)+1.55,0,-.26,'fly'));
   await frames(45);await p.screenshot({path:'.rally-'+id+'-low.png'});
   console.log(await move('salt'));await frames(55);await p.screenshot({path:'.rally-'+id+'-salt.png'});
 }
 if(mode==='trees'){
   for (const where of ['wood','fork','acacia','palm','small']){
     await move(where);await frames(38);
     await p.screenshot({path:'.rally-'+id+'-'+where+'.png',timeout:35000});
   }
 }
 if(mode==='wide'){
   await move('wide');await frames(55);await p.screenshot({path:'.rally-'+id+'-wide.png'});
   await move('shelter');await frames(55);await p.screenshot({path:'.rally-'+id+'-shade.png'});
 }
 console.log('errors',errors);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})


