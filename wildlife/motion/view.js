// The review runs a private instance of the actual game. Keep its internals out of the shipping build.
const $ = s => document.querySelector(s);
const frame = $('iframe'), args = new URL(location.href);
const list = {
  Spread: ['Wings', 'flamingo', 5.8],
  Stroll: ['Walk', 'baboon', 7.2],
  Climb: ['Climb', 'baboon', 11.22],
  Gallop: ['Run', 'leopard', 5.6],
};
// Originals stay on their Safari grounds. Each alternative in a pair shares a spot.
const trials=Object.keys(list);
const models={
  Lion:['Lion · layered mane','lion_cotw',517.21,-825.88],
  LionB:['Lion · solid mane','lion_walk',517.21,-825.88],
  Baboon:['Baboon','baboon',316.9,-331],
  Alligator:['Alligator · long','alligator_a',700.21,291.7],
  AlligatorB:['Alligator · short','alligator_b',700.21,291.7],
  Hippo:['Hippo · bank','hippo_a',715.43,376.72],
  HippoB:['Hippo · pool','hippo_b',715.43,376.72],
  Flamingo:['Flamingo','flamingo',29.78,196.88],
  Leopard:['Leopard','leopard',-63,-908.5],
  Elephant:['Elephant','elephant_b'],
  Giraffe:['Giraffe','giraffe_motions'],
  Zebra:['Zebra','zebra'],
  Gazelle:['Gazelle','gazelle'],
  Rhino:['Rhino','rhino_rebuilt'],
  Ostrich:['Ostrich','ostrich']
};
for(const [k,[label,kind]] of Object.entries(models))list[k]=[label,kind,5];
let name = Object.hasOwn(list,args.searchParams.get('action')) ? args.searchParams.get('action') : 'Spread';
let clock = 0, running = !matchMedia('(prefers-reduced-motion: reduce)').matches, slow = false;
const light = ['day','evening','dusk'].includes(args.searchParams.get('look')) ? args.searchParams.get('look') : 'day';
$('#light').value=light;
$('#light').onchange=()=>{args.searchParams.set('look',$('#light').value); location.replace(args.href)};
const clamp = t=>Math.min(1,Math.max(0,t));
const smooth = t=>clamp(t)**2*(3-2*clamp(t));
const showStatus = () => $('#play').textContent = running?'Pause':'Play';
$('#play').onclick=()=>{running=!running;showStatus()};
$('#speed').onclick=()=>{slow=!slow;$('#speed').setAttribute('aria-pressed',slow)};
$('#time').oninput=()=>{running=false;clock=+$('#time').value*list[name][2]/1000;showStatus()};
showStatus();


const surface=$('#orbit'),points=new Map();
let yawDelta=0,pitchDelta=0,zoom=1,manual=false,aimOffset=0;
function resetCamera(){
  yawDelta=pitchDelta=aimOffset=0;zoom=1;manual=false;points.clear();
}
$('#reset').onclick=resetCamera;
const distance=()=>{const [a,b]=points.values();return Math.max(4,Math.hypot(a.x-b.x,a.y-b.y))};
const scaleBy=f=>{zoom=Math.min(3,Math.max(.35,zoom*f));manual=true};
surface.onpointerdown=e=>{
  if(e.button!==0&&e.button!==2)return;
  surface.setPointerCapture(e.pointerId);
  points.set(e.pointerId,{x:e.clientX,y:e.clientY});
};
surface.onpointermove=e=>{
  const last=points.get(e.pointerId);
  if(!last)return;
  const old=points.size===2?distance():1;
  const dx=e.clientX-last.x,dy=e.clientY-last.y;
  last.x=e.clientX;last.y=e.clientY;
  if(points.size===2)scaleBy(old/distance());
  if(points.size>1||e.shiftKey||e.buttons===2){
    aimOffset=Math.max(-.6,Math.min(.7,aimOffset+dy/innerHeight*(points.size>1?.5:1)*zoom));
  }else{
    yawDelta-=dx*5.1/Math.max(350,innerWidth);
    pitchDelta=Math.max(-1.3,Math.min(1.4,pitchDelta+dy*3.1/innerHeight));
  }
  manual=true;
};
surface.onlostpointercapture=surface.onpointercancel=surface.onpointerup=e=>points.delete(e.pointerId);
surface.onwheel=e=>{e.preventDefault();scaleBy(Math.exp(Math.max(-.3,Math.min(.3,e.deltaY*(e.deltaMode?.038:.0013)))))};
surface.oncontextmenu=e=>e.preventDefault();
surface.ondblclick=resetCamera;
window.addEventListener('keydown',e=>{
  if(e.target.matches('input,select'))return;
  if(e.code==='KeyR')resetCamera();
  else if(e.code==='Space'&&!e.target.matches('button'))$('#play').click();
  else if(e.key==='+'||e.key==='=')scaleBy(.9);
  else if(e.key==='-')scaleBy(1.1);
  else if(e.key.startsWith('Arrow')){
    manual=true;
    yawDelta+=({'ArrowLeft':.1,'ArrowRight':-.1}[e.key]||0);
    pitchDelta+=({'ArrowUp':.085,'ArrowDown':-.085}[e.key]||0);
  }else return;
  e.preventDefault();
});

function sampleBones(animal, clip) {
  const keys=Object.entries(clip.tracks).map(([key,data])=>{
    const [bone,channel]=key.split('.');
    const target=animal.body.getObjectByName(bone)?.[channel];
    if(!target) throw new Error('Missing joint '+key);
    const size=channel==='position'?3:4;
    return { target, temp:target.clone(), data, size };
  });
  return phase=>{
    const pos=clamp(phase)*clip.frames;
    const frame=Math.min(clip.frames-1, Math.floor(pos)), f=pos-frame;
    for(const {target,temp,data,size} of keys) {
      if(data.length===size) {target.fromArray(data);continue}
      target.fromArray(data,frame*size);
      temp.fromArray(data,(frame+1)*size);
      if(size===4)target.slerp(temp,f);else target.lerp(temp,f);
    }
  };
}

async function open() {
  const clips=Promise.all(trials.map(k=>fetch('./motion/'+k+'.json',{cache:'no-cache'}).then(r=>r.json())));
  frame.src='/?place=plain&look='+light;
  await new Promise((resolve,reject)=>{
    const start=performance.now();
    const poll=()=>{
      const w=frame.contentWindow;
      if(w.__savanna?.animals.ready) return resolve();
      if(w.document.body?.textContent.includes('WebGPU is required for Savanna World.'))return reject(new Error('Open the secure Tailscale link in a WebGPU browser.'));
      if(performance.now()-start>105000) return reject(new Error('The game did not load. Open Safari to check WebGPU, then try again.'));
      setTimeout(poll,100);
    };
    poll();
  });
  const w=frame.contentWindow;
  const style=w.document.createElement('style');
  style.textContent='body > :not(canvas){display:none!important}';w.document.head.append(style);
  const {animals,player,camera,heightJ,grass}=w.__savanna;
  const cast={},actions={};
  const loaded=await clips;
  const climb=loaded.find(c=>c.name==='Climb');
  list.Climb[2]=climb.duration+.56;
  const ascent=climb.ascent??Array.from({length:climb.frames+1},(_,i)=>i/climb.frames);
  for(const clip of loaded) {
    const a=animals.list.find(a=>a.kind===list[clip.name][1]&&a.home.safari);
    cast[clip.name]=a;
    actions[clip.name]=sampleBones(a,clip);
  }
  const trackRest=[];
  for(const a of new Set(Object.values(cast)))a.body.traverse(b=>{
    if(b.isBone)trackRest.push([b,b.position.clone(),b.quaternion.clone()]);
  });
  const bird=cast.Spread;
  const wingScript=w.document.createElement('script');
  wingScript.type='module';wingScript.src='/wildlife/motion/feathers.js';
  await new Promise((resolve,reject)=>{
    w.addEventListener('fans-ready',resolve,{once:true});
    wingScript.onerror=()=>reject(new Error('The feather preview could not load.'));
    w.document.body.append(wingScript);
  });
  actions.Spread(0);
  const wingPose=w.makeWings(bird,await fetch('./motion/feathers.json',{cache:'no-cache'}).then(r=>r.json()));
  const shade=w.makeContacts(w.__savanna,cast);
  const group=animals.list.filter(a=>a.home===bird.home);
  const flock=new Set([bird.home]),monkeys=new Set([cast.Stroll.home]),cat=new Set([cast.Gallop.home]);
  const only={Spread:flock,Stroll:monkeys,Climb:monkeys,Gallop:cat};
  for(const [k,[label,kind]] of Object.entries(models)){
    const a=animals.list.find(b=>b.kind===kind&&b.home.safari);
    cast[k]=a;
    only[k]=new Set([a.home]);
    list[k][2]=a.idle.getClip().duration;
    $('#model').add(new Option(label,k));
  }
  $('#model').onchange=e=>{if(e.target.value)choose(e.target.value)};
  const originals=new Map(animals.list.map(a=>[a,a.body.position.clone()]));
  const baseUpdate=animals.update.bind(animals), baseGrass=grass.update.bind(grass);
  let heldAngle=null;
  function choose(k) {
    if(k!==name){resetCamera();heldAngle=null}
    name=k;clock=running?0:list[k][2]*.4;
    args.searchParams.set('action',name);history.replaceState(null,'',args.href);
    for(const el of $('#choices').children)el.setAttribute('aria-pressed',el.dataset.id===k);
    const a=cast[k];
    $('#model').value=models[k]?k:'';
    const species=models[k]?models[k][0].split(' ')[0].toLowerCase():list[k][1];
    $('#notes').href='./review.html#'+species;
    wingPose(0);
    for(const [b,p,q] of trackRest){b.position.copy(p);b.quaternion.copy(q)}
    for(const b of new Set([a,...trials.map(id=>cast[id])])){
      b.body.position.copy(originals.get(b));
      b.body.rotation.set(0,b.yaw,0);
      b.mixer.stopAllAction(); b.idle.reset().play();b.cur=b.idle;b.state='stand';b.timer=1e9;
      b.mixer.update(0);
    }
    document.title=(models[k]?.[0]||{Spread:'Flamingo wing stretch',Stroll:'Baboon walk',Climb:'Baboon climb',Gallop:'Leopard run'}[k])+' · Savanna Rally';
    window.wildlife={a,name:k};
  }
  for(const k of trials){
    const [label,kind]=list[k];
    const b=document.createElement('button');b.textContent=label;b.dataset.id=k;b.ariaLabel=kind+' '+label;
    b.onclick=()=>choose(k);$('#choices').append(b);
  }
  choose(name);
  // Optional inspection angle for the outer flight feathers. Reset restores the normal view.
  if(name==='Spread'&&args.searchParams.get('view')==='above'){
    heldAngle=2.35;manual=true;pitchDelta=1.29;zoom=camera.aspect<1?.97:1.12;
  }
  const aim=camera.position.clone();
  const face=(a,x,z,y,yaw,pitch=0)=>{
    a.body.position.set(x,y,z);a.yaw=yaw;a.body.rotation.set(pitch,yaw,0,'YXZ');
  };
  const place=(x,y,z,angle,elev,span,width)=>{
    const degrees=32+24*smooth((1-camera.aspect)*2);
    const fov=degrees*Math.PI/180;
    const d=Math.max(span,width/camera.aspect)/(2*Math.tan(fov/2));
    if(!manual||heldAngle===null)heldAngle=angle;
    angle=heldAngle+yawDelta;
    if(name==='Climb'){
      angle=Math.min(1.67,Math.max(-1.67,angle));yawDelta=angle-heldAngle;
    }
    const pitch=Math.max(-1.2,Math.min(1.45,Math.atan2(elev,d)+pitchDelta));
    const radius=Math.hypot(d,elev)*zoom,flat=radius*Math.cos(pitch);
    y+=span*aimOffset;
    const px=x+Math.sin(angle)*flat,pz=z+Math.cos(angle)*flat;
    let py=Math.max(heightJ(px,pz)+.20,y+radius*Math.sin(pitch),name==='Spread'?.13:-Infinity);
    camera.position.set(px,py,pz);
    if(name==='Climb'){
      const dx=px-265,dz=pz+330;
      if(Math.hypot(dx,dz)<3.25)camera.position.z=-330+Math.sqrt(3.25**2-dx*dx);
    }
    camera.fov=degrees;camera.updateProjectionMatrix();camera.lookAt(aim.set(x,y,z));
    camera.updateMatrixWorld();
  };
  function position(t){
    const a=cast[name];
    if(models[name]){
      const {x:ox,z:oz}=originals.get(a);
      const [,,x=ox,z=oz]=models[name],h=heightJ(x,z);
      const {height:H,length:L,width:W}=a.m;
      face(a,x,z,h,.91);
      const lead=name==='Rhino'?.98:name==='Elephant'?.69:name==='Baboon'?.13:name==='Leopard'?.25:0;
      const pad=name==='Baboon'?1.91:1.69;
      place(x+Math.sin(.91)*lead,h+H*.49,z+Math.cos(.91)*lead,-.22,
        Math.max(.32,.29*H),Math.max(H*pad,L*.68),Math.max(1.4*L,1.62*W,H*.94));
    }else if(name==='Spread'){
      const x=29.78,z=196.88,h=heightJ(x,z);
      face(a,x,z,h,light==='dusk'?.10:-.238);
      place(x,h+.95,z,light==='dusk'?.51+.036*Math.sin(t*.6):.245+.14*Math.sin(t*.6),camera.aspect<1?.61:.23,3.05,3.35);
    }else if(name==='Stroll'){
      const x=316.9+(t-3.6)*.685,z=-331+Math.sin(t*.75)*.14,h=heightJ(x,z);
      face(a,x,z,h-.001,Math.PI/2-.15*Math.cos(t*.75));
      place(x+.08,h+.42,z,.67-.32*t/7.2,.27,1.65,2.49);
    }else if(name==='Climb'){
      const phase=clamp((t-.28)/climb.duration);
      const frame=phase*climb.frames,i=Math.min(Math.floor(frame),climb.frames-1);
      const step=8*(ascent[i]+(ascent[i+1]-ascent[i])*(frame-i)),f=step%1;
      const drive=(Math.floor(step)+smooth((f-.375)/.625))*.231;
      const h=heightJ(265,-330)+1.84,z=-330+3.04-.022;
      face(a,265,z,h,Math.PI,-Math.PI/2);
      const glance=smooth((frame-80)/18)*smooth((136-frame)/18)+smooth((frame-216)/24);
      place(265,h+drive-.025+.10*glance,z+.29,.90+.14*Math.sin(t*.66),.12+.21*glance,
        2.76-.26*glance,1.94-.22*glance);
      return phase;
    }else{
      const x=-63+(t-2.8)*300*a.m.scale/.56,z=-908.5,h=heightJ(x,z);
      const slope=Math.atan2(heightJ(x+1.36,z)-heightJ(x-.70,z),2.06);
      face(a,x,z,h-.014,Math.PI/2,-slope);
      a.body.rotation.z=Math.atan2(heightJ(x+.36,z-.24)-heightJ(x+.36,z+.24),.48);
      place(x+.37,h+.80,z,.27-.35*t/5.6,.43,3.45,4.96);
    }
  }
  player.enabled=false;
  let rise=0;
  player.update=dt=>{
    const len=list[name][2];
    if(running) clock=(clock+dt*(slow?.5:1))%len;
    $('#time').value=clock/len*1000;
    $('#veil').style.opacity=running&&!models[name]&&name!=='Spread'?String(1-smooth(Math.min(clock,len-clock)/.22)):'0';
    rise=position(clock);
    window.wildlife.time=clock;
  };
  animals.update=()=>{
    const a=cast[name];
    baseUpdate(camera,true,0,null,only[name]);
    for(const b of animals.list)if(b!==a&&(name!=='Spread'||b.home!==bird.home))b.body.visible=false;
    if(models[name]){
      a.idle.time=clock;
      a.mixer.update(0);
    }else if(name==='Spread'){
      for(let i=0;i<group.length;i++){
        const b=group[i];
        b.idle.time=(clock+i*.57)%b.idle.getClip().duration;b.mixer.update(0);
        if(b!==a && (b.body.position.distanceToSquared(a.body.position)<10||b.body.position.distanceToSquared(a.body.position)>110))b.body.visible=false;
      }
      actions.Spread((clock-.76)/3.6);
    }else if(name==='Climb'){
      actions.Climb(rise);
    }else if(name==='Stroll'){
      actions.Stroll(clock/1.04%1);
    }else actions.Gallop(clock/.56%1);
    a.body.updateMatrixWorld(true);
    shade(name);
    if(name==='Spread'){
      wingPose((clock-.76)/3.6);
      a.body.updateMatrixWorld(true);
    }
  };
  grass.update=(cam,on,sec,opts)=>{
    const a=cast[name],p=a.body.position;
    opts.watch={x:p.x,y:name==='Climb'?heightJ(p.x,p.z)+.06:p.y+a.m.height*.10,z:p.z,half:a.m.length*.65,on:1};
    if(name==='Climb')opts.animals=[];
    baseGrass(cam,on,sec,opts);
  };
  $('#loading').hidden=true;$('#bar').hidden=false;$('#bar').style.visibility='visible';
}
open().catch(err=>{$('#loading').textContent=err.message;console.error(err)});