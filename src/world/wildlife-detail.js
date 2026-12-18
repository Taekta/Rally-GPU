// The foreground bird gets a pair of curved wings, each with a folded Blender shape.
// Reuse the bird's vertex colour shader and projected shadow. No texture or shadow map.
import * as T from 'three/webgpu';
export function makeWings(bird, feather) {
  const shape=new T.BufferGeometry();
  const colours=feather.p.map(hex=>new T.Color('#'+hex).toArray());
  shape.setAttribute('position',new T.Float32BufferAttribute(feather.v.flat(),3));
  shape.setAttribute('color',new T.Float32BufferAttribute(feather.c.flatMap(c=>colours[c]),3));
  shape.setIndex(feather.f.flat());
  shape.computeVertexNormals();
  const mesh=bird.body.getObjectByName('Object_77');
  const paint=mesh.material.clone();paint.side=T.DoubleSide;
  const tip=new T.Vector3(), shoulder=new T.Vector3();
  const wings=[-1,1].map(sign=>{
    const upper=bird.body.getObjectByName(sign>0?'Wing_Upper_L_06':'Wing_Upper_R_08');
    const lower=upper.children.find(b=>b.name.startsWith('Wing_Lower'));
    const wing=new T.Mesh(shape.clone(),paint);
    wing.frustumCulled=false;wing.visible=false;wing.name='flamingo-wing';
    const shadow=new T.Mesh(wing.geometry,bird.flat[0].material);
    shadow.frustumCulled=false;shadow.renderOrder=10;shadow.userData={n:bird.n,q:bird.q};
    shadow.visible=bird.flat[0].visible;
    shadow.name='flat-shadow';
    bird.flat.push(shadow);
    wing.add(shadow);
    bird.body.add(wing);
    wing.scale.x=sign;
    return {wing,upper,lower,sign,root:upper.quaternion.clone(),wrist:lower.quaternion.clone()};
  });
  const ease=t=>{t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)};
  let previousPhase;
  return t=>{
    const deform=previousPhase!==t;previousPhase=t;
    for(const {wing,upper,lower,sign,root,wrist} of wings){
      const phase=t-(sign<0?.014:0);
      const open=ease((phase-.086)/.202)*ease((.943-phase)/.19);
      wing.visible=open>.015;
      if(!wing.visible)continue;
      bird.body.worldToLocal(upper.getWorldPosition(shoulder));
      bird.body.worldToLocal(lower.getWorldPosition(tip));
      const pitch=Math.atan2(tip.y-shoulder.y,Math.hypot(tip.x-shoulder.x,tip.z-shoulder.z));
      // The existing folded mesh forms the coverts at the root. Let the new
      // surface carry the stroke without a second set of protruding tips.
      upper.quaternion.slerp(root,.86);
      lower.quaternion.slerp(wrist,.86);
      wing.position.copy(shoulder);
      wing.rotation.set(-.035*open,bird.m.heading+.27925,sign*open*(pitch*.56+.245),'YXZ');
      if(!deform)continue;
      const pos=wing.geometry.attributes.position;
      const flex=.058*Math.sin((phase-.229)*Math.PI*9)*open;
      const {rings,steps}=feather;
      // Move each complete chord together, including the primaries.
      for(let ring=0;ring<=rings;ring++){
        const s=ring/rings;
        const f=open*(1-.24*s*(1-open));
        const drop=s*s*flex,fold=s*(.10+.10*s)*Math.sin(Math.PI*open);
        for(let j=0;j<steps;j++){
          const i=ring*steps+j;
          const [x,y,z]=feather.v[i], [a,b,c]=feather.rest[i];
          pos.setXYZ(i,a+(x-a)*f,b+(y-b)*f-drop,c+(z-c)*f-fold);
        }
      }
      pos.needsUpdate=true;
      wing.geometry.computeVertexNormals();
    }
  };
};
// Cache just the front patch of the climb tree for four small contact shadows.
// Measure once when its instance appears. Only triangle plane tests run during a stroke.
function trunkSurface(scene,heightJ){
   const v=new T.Vector3();
   const treeY=heightJ(265,-330),triangles=[];
   for(const obj of scene.children.filter(o=>o.isInstancedMesh&&o.name.startsWith('bao'))){
     for(let i=0;i<obj.count;i++){
       const mat=new T.Matrix4();obj.getMatrixAt(i,mat);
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
   function bark(x,y){
     let depth=-Infinity;
     for(let i=0;i<triangles.length;i++){
       const tri=triangles[i],dx=x-tri[0],dy=y-tri[1];
       const u=dx*tri[3]+dy*tri[4],w=dx*tri[5]+dy*tri[6];
       if(u>=0&&w>=0&&u+w<=1)depth=Math.max(depth,tri[2]+u*tri[7]+w*tri[8]);
     }
     return depth;
   }
   return triangles.length?bark:null;
}
// One transparent mesh for the near feet, at the sampled terrain height.
// Its five radial fades cost no texture or additional shadow map.
export function makeContacts({scene,heightJ}) {
  const n=16,count=1+n*2;
  const geo=new T.BufferGeometry();
  const pos=new T.BufferAttribute(new Float32Array(5*count*3),3);
  const col=new T.BufferAttribute(new Float32Array(5*count*4),4);
  const idx=[];
  for(let b=0;b<5;b++)for(let j=0;j<n;j++){
    const c=b*count,i=c+1+j,k=c+1+(j+1)%n;
    idx.push(c,i,k,i,i+n,k,k,i+n,k+n);
  }
  geo.setAttribute('position',pos);geo.setAttribute('color',col);geo.setIndex(idx);
  const mat=new T.MeshBasicMaterial({vertexColors:true,transparent:true,side:T.DoubleSide,depthWrite:false,forceSinglePass:true});
  const mesh=new T.Mesh(geo,mat);
  mesh.name='animal-contacts';mesh.frustumCulled=false;mesh.visible=false;scene.add(mesh);
  const catFeet=new WeakMap();
  const v=new T.Vector3();
  let bark;
  return (name,a)=>{
    const cat=name==='Gallop';
    mesh.visible=!!a && (cat||name==='Climb'||name==='Stroll');
    if(!mesh.visible)return;
    if(cat&&!catFeet.has(a))catFeet.set(a,['b_L_F_paw','b_R_F_paw','b_L_B_paw','b_R_B_paw'].map(k=>a.body.getObjectByName(k)));
    const feet=cat?catFeet.get(a):a.feet;
    const sin=Math.sin(a.yaw),cos=Math.cos(a.yaw);
    if(name==='Climb'){
      bark??=trunkSurface(scene,heightJ);
      mesh.visible=!!bark;
      if(!bark)return;
      geo.setDrawRange(0,4*n*9);
      feet.forEach((bone,i)=>{
        bone.getWorldPosition(v);
        const hand=bone.name.includes('_Hand_'),x=v.x,y=v.y+(hand?.082:.053);
        const pressure=T.MathUtils.clamp((.128-v.z+bark(v.x,v.y))/.075,0,1);
        for(let j=-1;j<n*2;j++){
          const t=j*2*Math.PI/n,r=j<0?0:j<n?.48:1,k=i*count+1+j;
          const u=x+.105*Math.cos(t)*r,h=y+(hand?.183:.155)*Math.sin(t)*r;
          const depth=bark(u,h);
          pos.setXYZ(k,u,h,Number.isFinite(depth)?depth+.006:v.z-.06);
          col.setXYZW(k,.024,.011,.009,pressure*(j<0?.55:j<n?.32:0));
        }
      });
      pos.needsUpdate=col.needsUpdate=true;
      return;
    }
    geo.setDrawRange(0,idx.length);
    function spot(b,x,z,w,l,alpha){
      const c=b*count,h=heightJ(x,z)+.014;
      pos.setXYZ(c,x,h,z);col.setXYZW(c,.045,.017,.012,alpha);
      for(let j=0;j<2*n;j++){
        const t=j*2*Math.PI/n,f=j<n?.44:1,dx=w*Math.sin(t)*f,dz=l*Math.cos(t)*f;
        const u=x+dx*cos+dz*sin,s=z-dx*sin+dz*cos;
        pos.setXYZ(c+1+j,u,heightJ(u,s)+.014,s);col.setXYZW(c+1+j,.045,.017,.012,j<n?alpha*.50:0);
      }
    }
    const p=a.body.position;
    spot(0,p.x+sin*(cat?.45:.08),p.z+cos*(cat?.45:.08),cat?.49:.29,cat?1.18:.58,.17);
    feet.forEach((bone,i)=>{
      bone.getWorldPosition(v);
      const lift=Math.max(0,v.y-heightJ(v.x,v.z)-(cat?.09:.05));
      spot(i+1,v.x+sin*.06,v.z+cos*.06,cat?.15:.092,cat?.22:.16,.47*Math.max(0,1-lift/(cat?.20:.105)));
    });
    pos.needsUpdate=col.needsUpdate=true;
  };
};
