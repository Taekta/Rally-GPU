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


 await go('wildlife/motion.html?action=Spread&look='+look+'&view=above');
 await p.waitForFunction(()=>window.wildlife?.time>0,null,{timeout:110000});
 await p.locator('#play').click();
 const pose=async value=>{
   await p.locator('#time').evaluate((el,n)=>{el.value=n;el.dispatchEvent(new Event('input'))},value);
   await frames(4);
 };
 const turn=async(dx,dy,zoom=0)=>{
   await p.locator('#reset').click();await frames(3);
   const x=p.viewportSize().width*.58,y=p.viewportSize().height*.38;
   await p.mouse.move(x,y);await p.mouse.down();
   await p.mouse.move(x+dx,y+dy,{steps:9});await p.mouse.up();
   if(zoom)await p.mouse.wheel(0,zoom);
   await frames(5);
 };
 const angles=touch?[352,427,618]:[245,303,352,427,491,610,655];
 for(const n of angles){await pose(n);await shot('above'+n)}
 if(!touch){
   await pose(427);await turn(70,0,-60);await shot('front');
   await pose(352);await shot('raised');
   await turn(-235,18,0);await shot('side');
   await turn(-456,85,-90);await shot('behind');
   await pose(427);await shot('rear-low');
   await turn(70,267,-160);await shot('top');
   await pose(610);await shot('top2');
   await pose(665);await shot('tuck');
   await p.locator('#reset').click();
 }
 await p.locator('#play').click();
 console.log('WebGPU',await frames(70),'fps',await p.evaluate(()=>{
   const bird=wildlife.a;
   return bird.body.children.filter(o=>o.isMesh).map(o=>[o.geometry.attributes.position.count,o.geometry.index.count/3]);
 }),{errors});
 if(errors)throw Error('Rendering errors');
 }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})