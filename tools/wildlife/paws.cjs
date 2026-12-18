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


 await go('wildlife/motion.html?action=Gallop');
 await p.waitForFunction(()=>window.wildlife?.time>0,null,{timeout:110000});
 await p.locator('#play').click();await frames(4);
 const result=await p.evaluate(async()=>{
   const {a}=wildlife, {heightJ}=document.querySelector('iframe').contentWindow.__savanna;
   const pt=a.body.position.clone(),v=pt.clone(), rig=[];
   a.body.traverse(m=>{
     if(!m.isSkinnedMesh||m.name==='flat-shadow')return;
     const g=m.geometry.attributes;
     const verts=[];
     for(let i=0;i<g.position.count;i++){
       let w=0;
       for(let j=1;j<4;j++)if(g.skinWeight.getComponent(i,j)>g.skinWeight.getComponent(i,w))w=j;
       const name=m.skeleton.bones[g.skinIndex.getComponent(i,w)].name;
       if(!/^b_[LR]_[FB]_/.test(name))continue;
       const key=name.slice(2,5);
       const weight=g.skinWeight.getX(i)+g.skinWeight.getY(i)+g.skinWeight.getZ(i)+g.skinWeight.getW(i);
       verts.push({i,key,name,weight});
     }
     rig.push({m,verts});
   });
   const clip=await (await fetch('motion/Gallop.json')).json();
   const tracks=Object.entries(clip.tracks).map(([s,data])=>{
     const [k,c]=s.split('.');
     return [a.body.getObjectByName(k)[c],data,c==='position'?3:4];
   });
   const rows=[];
   for(let f=0;f<clip.frames;f++){
     for(const [target,data,n] of tracks)target.fromArray(data,data.length===n?0:f*n);
     a.body.updateMatrixWorld(true);
     const min={L_B:999,R_B:999,L_F:999,R_F:999},id={},paw={};
     for(const k of Object.keys(min)){
       const b=a.body.getObjectByName('b_'+k+'_paw');
       b.getWorldPosition(v);
       paw[k]=[Math.round(1000*(v.y-pt.y)),Math.round(1000*(v.x-pt.x))];
     }
     for(const {m,verts} of rig){
       m.skeleton.update();
       for(const {i,key,name,weight} of verts){
         m.getVertexPosition(i,v).applyMatrix4(m.matrixWorld);
         const d=v.y-pt.y;
         if(d*1000<min[key]){
           min[key]=+(1000*d).toFixed(2);id[key]=[name,i,+weight.toFixed(5),+v.clone().sub(pt).x.toFixed(3)];
         }
       }
     }
     rows.push({min,id,paw});
   }
   return rows;
 });
 fs.writeFileSync(dir+'paw.json',JSON.stringify(result));
 for(let i=0;i<result.length;i+=2){
   let {min,id,paw}=result[i];
   console.log(i,Object.keys(min).map(k=>k+' '+paw[k][0]+'/'+Math.round(min[k])+' '+id[k][1]).join(' | '));
 }
 console.log(result[6],result[23]);
 console.log('Errors',errors);
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})