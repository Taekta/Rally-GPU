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
 await p.addStyleTag({content:'body > :not(canvas){display:none!important}'});
 const kinds=['lion_walk','lion_cotw','hippo_a','hippo_b','alligator_a','alligator_b'];
 const results=await p.evaluate(()=>{
  const {animals,heightJ,camera,grass,player}=__savanna;
  const update=animals.update.bind(animals),grassUpdate=grass.update.bind(grass);
  let a,solo;
  window.compareWildlife=kind=>{
   a=animals.list.find(a=>a.kind===kind&&a.home.safari);
   const [x,z,d,eye,y]=kind.startsWith('lion')?[517.21,-825.88,5.8,1.32,1.11]:kind.startsWith('hippo')?[715.43,376.72,7.4,1.34,1.06]:[700.21,291.7,6.45,1.12,.39];
   const h=heightJ(x,z);
   a.body.position.set(x,h,z);a.body.rotation.set(0,-.48,0);a.yaw=-.48;
   a.state='stand';a.timer=10000;a.mixer.stopAllAction();a.idle.reset().play();a.idle.time=a.idle.getClip().duration*.33;a.cur=a.idle;
   a.mixer.update(0);solo=new Set([a.home]);
   camera.position.set(x-d*.985,h+eye,z+d*.175);camera.fov=29;camera.updateProjectionMatrix();
   camera.lookAt(x,h+y,z);camera.updateMatrixWorld();
  };
  player.update=()=>{};
  animals.update=()=>{
   if(!a)return;
   update(camera,true,0,null,solo);
   for(let b of animals.list)if(b!==a)b.body.visible=false;
  };
  grass.update=(cam,on,time,opts)=>{
   if(a){let q=a.body.position;opts.watch={x:q.x,y:q.y+.145,z:q.z,half:3.6,on:1}}
   grassUpdate(cam,on,time,opts);
  };
  // Sample deformed skin against a level floor, independent of incidental hills or grass.
  let results={};
  for(const b of animals.list.filter(b=>b.home.safari&&!b.kind.endsWith('_calf'))){
   if(results[b.kind])continue;
   let meshes=[];b.body.traverse(o=>{if(o.isSkinnedMesh&&o.name!=='flat-shadow')meshes.push(o)});
   const point=b.body.position.clone();
   let row=[];
   for(const action of [b.idle,b.walk]){
    b.mixer.stopAllAction();action.reset().play();
    let lows=[],bones=[];
    for(let i=0;i<12;i++){
     action.time=action.getClip().duration*i/12;
     b.mixer.update(0);b.body.updateMatrixWorld(true);let low=10000,source;
     for(const m of meshes){m.skeleton.update();for(let j=0;j<m.geometry.attributes.position.count;j++){const y=m.getVertexPosition(j,point).applyMatrix4(m.matrixWorld).y-b.body.position.y;if(y<low){low=y;let g=m.geometry.attributes,channel=0;for(let t=1;t<4;t++)if(g.skinWeight.getComponent(j,t)>g.skinWeight.getComponent(j,channel))channel=t;source=m.skeleton.bones[g.skinIndex.getComponent(j,channel)].name}}}
     lows.push(Math.round(low*1000)/10);bones.push(source);
    }
    row.push([Math.min(...lows),Math.max(...lows),bones[lows.indexOf(Math.min(...lows))]]);
   }
   results[b.kind]=row;
  }
  return results;
 });
 console.log('cm above level floor [idle, walk]',JSON.stringify(results));
 for(const k of mode==='low'?[]:kinds){
   await p.evaluate(k=>window.compareWildlife(k),k);await frames(24);
   await shot(k);
 }
 console.log({errors});
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})