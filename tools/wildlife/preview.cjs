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

 if(mode==='notes'){
   await go('wildlife/review.html');
   await p.waitForFunction(()=>document.images.length>0&&Array.from(document.images).filter(im=>im.src).every(im=>im.complete&&im.naturalWidth>0));
   await shot('top');
   for(let key of await p.locator('#species button').evaluateAll(els=>els.map(el=>el.dataset.key))){
     await p.locator('[data-key="'+key+'"]').click();
     await p.waitForFunction(key=>[...document.querySelectorAll('figure img')].every(i=>i.src.endsWith('/'+key+'.jpg')&&i.naturalWidth===960),key);
     if(['lion','hippo','alligator'].includes(key)){
       await p.locator('#match').click();
       await p.waitForFunction(key=>[...document.querySelectorAll('figure img')].every(i=>i.src.includes(key+'_')&&i.naturalWidth===960),key);
       await shot('pair-'+key);
       await p.locator('#normal').click();
     }
     await p.locator('#close').click();
     await p.waitForFunction(()=>document.querySelector('dialog img').naturalWidth===960&&document.querySelector('dialog').open);
     await p.keyboard.press('Escape');
   }
   console.log('12 pairs and zoom opened');
   console.log('overflow',await p.evaluate(()=>[document.documentElement.scrollWidth,innerWidth,document.images.length]));
   await p.locator('button[data-key="hippo"]').click();
   await shot('hippo');
   await p.locator('button[data-key="baboon"]').click();
   await shot('baboon');
 }else{
 await go('wildlife/motion.html?look='+look);
 await p.waitForFunction(()=>window.wildlife?.time>0,null,{timeout:110000}).catch(async e=>{await shot('error');console.log(await p.locator('body').innerText());throw e});
 await frames(12);
 await p.locator('#play').click();
 if(mode==='models'){
   const ids=await p.locator('#model option').evaluateAll(els=>els.map(b=>b.value).filter(Boolean));
   for(const k of ids){
     await p.locator('#model').selectOption(k);await frames(15);
     await shot(k);
     const v=await p.evaluate(()=>[wildlife.name,wildlife.a.kind,wildlife.a.body.visible,document.querySelector('iframe').contentWindow.__savanna.animals.drawn,document.querySelector('header').scrollWidth,innerWidth]);
     if(k!==v[0]||!v[2]||!v[3]||v[4]>v[5])throw Error('Model not visible or overflow '+JSON.stringify(v));
     console.log(k,v[1],v[3]);
   }
 }
 for(const k of (keys.length?keys:mode==='models'?[]:['Spread','Climb','Gallop','Stroll'])){
   await p.locator('[data-id="'+k+'"]').click();await frames(10);
   if(mode==='ground'){
     const row=[];
     for(let i=0;i<32;i++){
      await p.locator('#time').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},(k==='Gallop'?300:300)+Math.round((k==='Gallop'?100:145)*i/32));
      await frames(3);
      row.push(await p.evaluate(()=>{
        const {a}=wildlife,{heightJ}=document.querySelector('iframe').contentWindow.__savanna;
        const point=a.body.position.clone(),base=point.y;
        let low=100,rel=100,which='';
        a.body.traverse(m=>{
          if(!m.isSkinnedMesh||m.name==='flat-shadow')return;
          m.skeleton.update();
          for(let i=0;i<m.geometry.attributes.position.count;i++){
            m.getVertexPosition(i,point).applyMatrix4(m.matrixWorld);
            if(point.y>base+.3)continue;
            const h=point.y-heightJ(point.x,point.z);
            if(h<low){
              low=h;rel=point.y-base;
              const g=m.geometry.attributes;
              which=m.skeleton.bones[g.skinIndex.getX(i)].name;
            }
          }
        });
        return [Math.round(low*1000),Math.round(rel*1000),which.replace(/macaque_|_bone/g,'')];
      }));
     }
     console.log(k,'lowest mm, relative mm, bone',JSON.stringify(row));
     continue;
   }
   const phases=mode==='quick'?[k==='Climb'?385:370]:mode==='detail'?(k==='Spread'?[245,317,427,491,610,352]:k==='Climb'?[185,304,385,488,655,797,919]:k==='Gallop'?[300,327,343,365,380]:[302,341]):k==='Spread'?[40,217,303,355,427,492,610,678]:k==='Climb'?[115,380,700,895]:k==='Gallop'?[300,315,330,346,362,365,375,380]:[260,302,341];
   for(const n of phases){
     await p.locator('#time').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},n);
     await frames(6);await shot(k+n);
   }
   if(mode==='orbit'||mode==='quick'||mode==='detail'){
     const loc=()=>p.evaluate(()=>document.querySelector('iframe').contentWindow.__savanna.camera.position.toArray());
     const before=await loc();
     const v=p.viewportSize(),x=v.width*.57,y=v.height*.5;
     if(!touch){
       await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+(k==='Climb'?235:-221),y+33,{steps:10});await p.mouse.up();
       await p.mouse.wheel(0,-160);
       if(mode==='detail'&&k==='Spread'){
         await frames(4);await shot(k+'-side');
         await p.locator('#reset').click();await frames(4);
         await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+63,y,{steps:4});await p.mouse.up();
       }
     }else{
       const session=await p.context().newCDPSession(p);
       const point=(id,dx,dy)=>({id,x:Math.round(x+dx),y:Math.round(y+dy)});
       const drag=(type,...touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints});
       await drag('touchStart',point(0,0,0));
       await drag('touchMove',point(0,k==='Climb'?69:-75,40));
       await drag('touchEnd');
       await drag('touchStart',point(0,-50,0),point(1,50,0));
       await drag('touchMove',point(0,-75,0),point(1,75,0));
       await drag('touchEnd');await session.detach();
     }
     await frames(6);await shot(k+'-turn');
     const after=await loc();
     await p.locator('#reset').click();await frames(5);
     const back=await loc();
     const diff=a=>Math.hypot(...a.map((v,i)=>v-before[i]));
     if(diff(after)<.3||diff(back)>.005)throw Error('Camera test failed '+JSON.stringify({before,after,back}));
     console.log(k,'orbit & reset',diff(after).toFixed(2),diff(back).toFixed(3));
   }
   await p.locator('#play').click();let fps=await frames(65);
   console.log(k,fps,await p.evaluate(()=>{let w=document.querySelector('iframe').contentWindow;let info=w.__renderer.info.render;return [w.__savanna.animals.drawn,info.drawCalls,info.triangles,w.__savanna.animals.count]}));
   await p.locator('#play').click();
 }
 await p.locator('#speed').click();
 }
 console.log({errors});if(errors)throw Error("WebGPU preview errors");
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})