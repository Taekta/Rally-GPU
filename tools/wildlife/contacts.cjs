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


 await go('wildlife/motion.html?action=Climb');
 await p.waitForFunction(()=>window.wildlife?.time>0,null,{timeout:110000});
 await p.locator('#play').click();await frames(4);
 const result=await p.evaluate(async()=>{
   const {a}=wildlife, {heightJ,scene}=document.querySelector('iframe').contentWindow.__savanna;
   const treeY=heightJ(265,-330), v=a.body.position.clone();
   const triangles=[];
   for(const obj of scene.children.filter(o=>o.isInstancedMesh&&o.name.startsWith('bao'))){
     for(let i=0;i<obj.count;i++){
       const mat=obj.matrixWorld.clone();obj.getMatrixAt(i,mat);
       if(Math.abs(mat.elements[12]-265)>.05||Math.abs(mat.elements[14]+330)>.05)continue;
       mat.premultiply(obj.matrixWorld);
       const g=obj.geometry, vertices=[];
       for(let j=0;j<g.attributes.position.count;j++)vertices.push(v.clone().fromBufferAttribute(g.attributes.position,j).applyMatrix4(mat));
       for(let j=0;j<(g.index?.count??vertices.length);j+=3){
         const [a,b,c]=[0,1,2].map(n=>vertices[g.index?g.index.getX(j+n):j+n]);
         if(Math.min(a.x,b.x,c.x)>265.62||Math.max(a.x,b.x,c.x)<264.38||Math.min(a.y,b.y,c.y)>treeY+5||Math.max(a.y,b.y,c.y)<treeY+.65||Math.max(a.z,b.z,c.z)<-327.6)continue;
         const dx=b.x-a.x,dy=b.y-a.y,sx=c.x-a.x,sy=c.y-a.y,d=dx*sy-dy*sx;
         if(Math.abs(d)>1e-9)triangles.push([a.x,a.y,a.z,sy/d,-sx/d,-dy/d,dx/d,b.z-a.z,c.z-a.z]);
       }
     }
   }
   function gap(x,y,z){
     let depth=-Infinity;
     for(let i=0;i<triangles.length;i++){
       const tri=triangles[i],dx=x-tri[0],dy=y-tri[1];
       const u=dx*tri[3]+dy*tri[4],w=dx*tri[5]+dy*tri[6];
       if(u>=0&&w>=0&&u+w<=1)depth=Math.max(depth,tri[2]+u*tri[7]+w*tri[8]);
     }
     return z-depth;
   }
   const rig=[];
   a.body.traverse(m=>{
     if(!m.isSkinnedMesh||m.name==='flat-shadow')return;
     const g=m.geometry.attributes;
     const verts=[];
     for(let i=0;i<g.position.count;i++){
       let w=0;
       for(let j=1;j<4;j++)if(g.skinWeight.getComponent(i,j)>g.skinWeight.getComponent(i,w))w=j;
       const name=m.skeleton.bones[g.skinIndex.getComponent(i,w)].name;
       const part=name.match(/^macaque_([lr])_(Hand|Thumb|Index|Middle|Ring|Pinky|Finger|Ankle|Foot)/);
       const key=part?part[1]+(/Finger|Foot|Ankle/.test(part[2])?'F':'H'):'other';
       verts.push({key,name});
     }
     rig.push({m,verts});
   });
   const clip=await (await fetch('motion/Climb.json')).json();
   const tracks=Object.entries(clip.tracks).map(([s,data])=>{
     const [k,c]=s.split('.');
     return [a.body.getObjectByName(k)[c],data,c==='position'?3:4];
   });
   const rows=[];
   for(let f=0;f<=clip.frames;f+=.25){
     for(const [target,data,n] of tracks){
       const index=Math.floor(f);
       target.fromArray(data,data.length===n?0:index*n);
       if(f>index&&data.length>n){
         const next=target.clone().fromArray(data,(index+1)*n);
         if(n===4)target.slerp(next,f-index);else target.lerp(next,f-index);
       }
     }
     a.body.updateMatrixWorld(true);
     const min={lF:999,rF:999,lH:999,rH:999,other:999},id={};
     for(const {m,verts} of rig){
       m.skeleton.update();
       for(let i=0;i<verts.length;i++){
         m.getVertexPosition(i,v).applyMatrix4(m.matrixWorld);
         if(v.z>-326.68)continue;
         const d=gap(v.x,v.y,v.z);
         const {key,name}=verts[i];
         if(d*1000<min[key]){min[key]=+(1000*d).toFixed(2);id[key]=name}
       }
     }
     const idx=Math.min(clip.frames-1,Math.floor(f));
     const ascent=160*(clip.ascent[idx]+(clip.ascent[idx+1]-clip.ascent[idx])*(f-idx));
     rows.push({min,id,ascent});
   }
   return {triangles:triangles.length,treeY,rows};
 });
 fs.writeFileSync(dir+'contact.json',JSON.stringify(result));
 console.log('Surface triangles',result.triangles);
 for(const [key,offset] of [['lF',0],['lH',10],['rF',20],['rH',30],['other',0]]){

  console.log(key,'closest vertex mm per grip',[-1,0,1,2,3].map(n=>{
    const rows=result.rows.filter((r,i)=>r.ascent>=40*n+offset+9&&r.ascent<=40*(n+1)+offset).map(r=>r.min[key]);
    return rows.length?[Math.min(...rows),Math.max(...rows)]:[];
  }));
 }
 const penetration=Math.min(...result.rows.flatMap(r=>Object.values(r.min)));
 const planted=Math.min(...result.rows.map(r=>['lF','lH','rF','rH'].filter(k=>r.min[k]<4).length));
 console.log('samples',result.rows.length,'smallest clearance (mm)',penetration,'minimum planted',planted,'errors',errors);
 if(errors||penetration<0||planted<3)throw Error('Contact or support regression');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})