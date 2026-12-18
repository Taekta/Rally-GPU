"""Bake compact extra actions against Rally's original GLB joints. Run in Blender 5.2 from project root.
blender -b --factory-startup --python-exit-code 1 -P tools/wildlife/bake.py
No mesh, material, source clip or game export is rewritten.
"""
from pathlib import Path
import sys, struct, json, bisect
from math import cos, sin, tau, radians, sqrt, pi
import bpy
from mathutils import Vector as V, Quaternion as Q, Matrix
sys.path.insert(0,str(Path(__file__).parent))
from audit import load
base=Path.cwd()
out=base/'wildlife'/'motion'
out.mkdir(exist_ok=True)
scratch=base/'work'/'wildlife'
scratch.mkdir(parents=True,exist_ok=True)
C=Matrix.Rotation(pi/2,4,'X')
def quat(a): return Q((a[3],*a[:3])).normalized()
def rot(axis,angle): return Q({'x':(1,0,0),'y':(0,1,0),'z':(0,0,1)}[axis],radians(angle))
def smooth(t):
 t=max(0,min(1,t));return t*t*(3-2*t)
def curve(t,keys):
 for (a,x),(b,y) in zip(keys,keys[1:]):
  if t<=b:return x+(y-x)*smooth((t-a)/(b-a))
 return keys[-1][1]
class Animal:
 def __init__(self,file,clip):
  path=base/'public/models/animals'/(file+'.glb')
  self.rig=r=load(path);self.file=file
  r.animation_data_clear()
  b=path.read_bytes(); n=struct.unpack_from('<I',b,12)[0]
  g=json.loads(b[20:20+n])
  def data(i):
   a=g['accessors'][i];v=g['bufferViews'][a['bufferView']]
   size={'VEC4':4,'VEC3':3,'SCALAR':1}[a['type']]
   return list(struct.iter_unpack('<'+'f'*size,b[28+n+v['byteOffset']+a.get('byteOffset',0):][:a['count']*size*4]))
  self.nodes={v['name']:v for v in g['nodes'] if v.get('name') in r.pose.bones}
  self.parent={p.name:p.parent.name if p.parent else None for p in r.pose.bones}
  self.channels=[]
  a=next(a for a in g['animations'] if a['name']==clip)
  for ch in a['channels']:
   t=ch['target'];name=g['nodes'][t['node']]['name'];s=a['samplers'][ch['sampler']]
   if name not in self.nodes or t['path']=='scale':continue
   isq=t['path']=='rotation'
   self.channels.append((name,isq,[v[0] for v in data(s['input'])],list(map(quat if isq else V,data(s['output'])))))
  self.duration=max(times[-1] for _,_,times,_ in self.channels)
  self.sample(None)
  # Compensate for Blender's per-bone rest roll. Author in local armature units, +Y up and +Z forward.
  self.offset={p.name:(C@self.M(p.name)).inverted()@p.bone.matrix_local for p in r.pose.bones}
 def sample(self,phase):
  self.q={k:quat(n.get('rotation',[0,0,0,1])) for k,n in self.nodes.items()}
  self.p={k:V(n.get('translation',[0,0,0])) for k,n in self.nodes.items()}
  self.edited=set(); self.moves=set()
  if phase==None:return
  time=self.duration*phase
  for k,isq,t,vals in self.channels:
   i=max(0,min(len(t)-2,bisect.bisect_right(t,time)-1))
   f=min(1,max(0,(time-t[i])/max(.000001,t[i+1]-t[i]))) if len(t)>1 else 0
   (self.q if isq else self.p)[k]=vals[i].slerp(vals[i+1],f) if isq and len(t)>1 else vals[i].lerp(vals[i+1],f) if len(t)>1 else vals[0].copy()
 def M(self,k):
  if not k:return Matrix.Rotation(-pi/2,4,'X') if self.file=='leopard' else Matrix.Identity(4)
  return self.M(self.parent[k])@Matrix.LocRotScale(self.p[k],self.q[k],None)
 def pos(self,k):return self.M(k).translation
 def turn(self,k,q):
  r=self.M(self.parent[k]).to_quaternion()
  self.q[k]=(r.inverted()@q@r@self.q[k]).normalized();self.edited.add(k)
 def move(self,k,v):
  self.p[k]=self.p[k]+self.M(self.parent[k]).to_quaternion().inverted()@V(v);self.moves.add(k)
 def aim(self,k,child,direction):
  self.turn(k,(self.pos(child)-self.pos(k)).rotation_difference(V(direction)))
 def two(self,a,b,c,end,pole):
  start=self.pos(a);axis=end-start
  A=(self.pos(b)-start).length;B=(self.pos(c)-self.pos(b)).length
  d=min(A+B-.0001,max(abs(A-B)+.0001,axis.length))
  axis.normalize()
  side=(pole-axis*pole.dot(axis)).normalized()
  along=(A*A+d*d-B*B)/(2*d)
  mid=start+axis*along+side*sqrt(max(0,A*A-along*along))
  self.aim(a,b,mid-start);self.aim(b,c,end-self.pos(b))
 def bake(self,name,duration,n,pose):
  rig=self.rig;sc=bpy.context.scene
  ad=rig.animation_data_create();act=bpy.data.actions.new(name)
  ad.action=act;ad.action_slot=act.slots.new(id_type='OBJECT',name=rig.name)
  act.use_fake_user=True
  sc.frame_start=0;sc.frame_end=n;sc.render.fps=n;sc.render.fps_base=duration
  prev={};rotated=set();moved=set()
  for i in range(n+1):
   pose(self,i/n);rotated.update(self.edited);moved.update(self.moves)
   # Convert the target poses into real editable keyframes on the imported armature.
   mat={p.name:C@self.M(p.name)@self.offset[p.name] for p in rig.pose.bones}
   for p in rig.pose.bones:
    k=p.name;pr=p.parent
    ma=(p.bone.matrix_local.inverted()@pr.bone.matrix_local@mat[pr.name].inverted()@mat[k]) if pr else p.bone.matrix_local.inverted()@mat[k]
    q=ma.to_quaternion()
    if k in prev and q.dot(prev[k])<0:q.negate()
    prev[k]=q
    p.rotation_mode='QUATERNION';p.rotation_quaternion=q;p.location=ma.translation
    if i==0 or k in rotated or k in moved:
     p.keyframe_insert('rotation_quaternion',frame=i,group=k)
     if i==0 or k in moved:p.keyframe_insert('location',frame=i,group=k)
  for fc in act.layers[0].strips[0].channelbags[0].fcurves:
   for key in fc.keyframe_points:key.interpolation='LINEAR'
  # Export only the channels needed by the preview, sampled back from Blender's evaluated poses.
  tracks={};prev={}
  for i in range(n+1):
   sc.frame_set(i)
   def read(k):return C.inverted()@rig.pose.bones[k].matrix@self.offset[k].inverted() if k else self.M(None)
   for k in sorted(rotated|moved):
    m=read(self.parent[k]).inverted()@read(k)
    q=m.to_quaternion()
    if k in prev and q.dot(prev[k])<0:q.negate()
    prev[k]=q
    if k in rotated:tracks.setdefault(k+'.quaternion',[]).extend(round(x,6) for x in (q.x,q.y,q.z,q.w))
    if k in moved:tracks.setdefault(k+'.position',[]).extend(round(x,5) for x in m.translation)
  for k,v in list(tracks.items()):
   w=4 if k.endswith('quaternion') else 3
   if max(abs(x-v[i%w]) for i,x in enumerate(v))<.0005:tracks[k]=v[:w]
  result={'name':name,'duration':duration,'frames':n,'tracks':tracks}
  if name=='Climb':result['ascent']=[climb_frame(i)/160 for i in range(n+1)]
  (out/(name+'.json')).write_text(json.dumps(result,separators=(',',':')))
  sc.frame_set(n//2)
  print('BAKED',name,len(tracks),n)
 def save(self):
  bpy.context.preferences.filepaths.save_version=0
  bpy.ops.wm.save_as_mainfile(filepath=str(scratch/(self.file+'.blend')),compress=True)

# Folded -> small gathering motion -> high reach -> two strokes -> fold, wrists trailing.
def spread(a,t):
 a.sample(0)
 for side,sign,u,l in [('L',1,'06','07'),('R',-1,'08','09')]:
  upper='Wing_Upper_'+side+'_'+u;lower='Wing_Lower_'+side+'_'+l
  x=t-(.014 if sign<0 else 0)
  open=curve(x,[(0,0),(.10,.08),(.26,.99),(.38,1),(.73,.97),(.90,.12),(.98,0)])
  wrist=curve(x,[(0,0),(.13,0),(.32,1),(.70,1),(.85,.4),(.965,0)])
  lift=curve(x,[(0,0),(.1,-6),(.26,58),(.35,47),(.46,-1),(.57,52),(.68,5),(.77,25),(.92,-2),(.99,0)])
  a.turn(upper,rot('z',sign*lift)@rot('y',-sign*68*open))
  a.turn(lower,rot('z',-sign*lift*.36)@rot('y',-sign*12*wrist))
 for j in ('Neck_07_012','Neck_06_013','Neck_05_014','Head_Rotate_019'):
  a.turn(j,rot('x',curve(t,[(0,0),(.1,3),(.31,-3.5),(.46,1),(.57,-3),(.78,-1),(.95,0)])))
# Bark sampled on each side of the animal on the +Z face of the real baobab.
# Height starts 15 cm above ground, in 20 cm increments. Positive rig X is west.
WEST=[2.858,2.862,2.906,2.938,2.97,3.006,3.049,3.053,3.058,3.062,3.067,3.068,3.061,3.035,2.994,2.954,2.931,2.935,2.939,2.943,2.947,2.951,2.955,2.959,2.963]
EAST=[2.788,2.659,2.784,2.824,2.856,2.898,2.944,2.99,3.036,3.082,3.095,3.099,3.094,3.087,3.08,3.072,3.065,3.057,3.029,3.021,3.025,3.024,3,2.977,2.953]
def bark(side,z):
 row=WEST if side>0 else EAST
 n=(1.84-.076+.021*z-.15)/.2
 i=min(len(row)-2,int(n))
 return (row[i]+(row[i+1]-row[i])*(n-i)-3.04)/.021
def climb_bark(a,t):
 # Four weight transfers per cycle. The planted limbs have world-space targets,
 # indexed by grip number. One releases, then lands before the next releases.
 from math import floor,atan,degrees
 p=4*t;wave=tau*p
 # The driver bone is above the palm or sole. Correct for its thickness at
 # each landing, measured against the skinned fingertips on the trunk mesh.
 pad_mm={'lH':[16,29,20,17,17], 'rH':[12,12,13,21,12],
         'lF':[7,19,19,22,49], 'rF':[36,36,10,7,7]}
 def reach(offset,base,pad):
  k=floor(p-offset)
  f=min(1,(p-offset-k)/.209)
  pad=pad_mm[pad]+[pad_mm[pad][-1]]*2
  thickness=pad[max(k,0)]+(pad[k+1]-pad[max(k,0)])*smooth(f)
  return base+22*(k-1+offset+smooth(f)),sin(pi*f)**2,thickness/21
 # Lower the hips while lifting a foot. After it lands, extend the bent leg
 # under load and pull against the opposite arm. No imposed constant ascent.
 step=floor(2*p)
 f=2*p-step
 drive=11*(step+smooth((f-.375)/.625))-1.28*sin(pi*min(1,f/.45))**2
 a.sample(0)
 a.edited.update(k for k,isq,*_ in a.channels if isq)
 a.moves.update(k for k,isq,*_ in a.channels if not isq)
 palm={k:a.M(k).to_quaternion() for k in a.nodes if k.endswith(('_Hand_bone','_Foot_bone'))}
 plane=(bark(1,drive)+bark(-1,drive))*.5
 pelvis='macaque_Pelvis_bone'
 a.move(pelvis,(-2.4*cos(wave-.22),plane-8.8+1.4*sin(2*wave),drive))
 a.turn(pelvis,rot('y',6*sin(wave-.8))@rot('z',4*cos(wave)))
 a.turn('macaque_Spine1_bone',rot('x',4+2.3*cos(2*wave-.4))@rot('y',-7*sin(wave))@rot('z',-7*cos(wave)))
 a.turn('macaque_Spine3_bone',rot('x',-2+2*sin(2*wave))@rot('y',-5*sin(wave-.6)))
 a.turn('macaque_Neck_bone',rot('x',7-3*sin(2*wave)))
 a.turn('macaque_Head_bone',rot('y',8*sin(wave+.8)+9*sin(.34*wave))@rot('x',9-3*cos(2*wave)))
 for j,v in enumerate([47,18,12,4,-10,-7,-4],1):
  a.turn('macaque_Tail_%d_bone'%j,rot('x',v+2.7*sin(wave-j*.5))@rot('y',3*sin(wave-j*.56)))
 for side,sign in [('l',1),('r',-1)]:
  prefix='macaque_'+side+'_'
  def bones(*parts):return [prefix+p+'_bone' for p in parts]
  upper,elbow,hand=bones('Humerus','Forearm','Hand')
  thigh,knee,ankle,foot=bones('Thigh','Knee','Ankle','Foot')
  off=.5 if sign<0 else 0
  z,lift,gap=reach(off+.25,37,side+"H")
  angle=degrees(atan((bark(sign,z+9)-bark(sign,z))/9))
  target=V((sign*10.8,bark(sign,z)+gap+1.9+lift*3.15,z))
  a.two(upper,elbow,hand,target,V((sign*.76,.35,-1)))
  a.turn(hand,rot('y',sign*5)@rot('x',(8 if sign>0 else -9)-lift*14-angle)@palm[hand]@a.M(hand).to_quaternion().inverted())
  for finger in ('Index','Middle','Ring','Pinky'):
   a.turn(prefix+finger+'_2_bone',rot('x',20-14*lift))
  z,lift,gap=reach(off,-9,side+"F")
  angle=degrees(atan((bark(sign,z+6)-bark(sign,z))/6))
  target=V((sign*10.45,bark(sign,z)+gap+1.53+lift*3.3,z))
  toe=V((.6*sign,-1.55,4.6))
  a.two(thigh,knee,ankle,target-toe,V((sign*.93,.60,1)))
  a.aim(ankle,foot,toe)
  a.turn(foot,rot('y',sign*12)@rot('x',-lift*12-angle)@palm[foot]@a.M(foot).to_quaternion().inverted())

# Keep the same four climbing cycles. The two holds fall on four-limb
# support frames, so a turn of the neck never shifts a grip.
def climb_frame(frame):
 if frame<=80:return frame
 if frame<=136:return 80
 return min(160,frame-56)
def watch(a,t):
 frame=round(t*292)
 climb_bark(a,climb_frame(frame)/160)
 if 80<frame<136:
  u=(frame-80)/56
  # A quick look over the near shoulder, a second glance lower, then back up.
  yaw=curve(u,[(0,0),(.10,-10),(.31,-69),(.47,-71),(.59,-79),(.71,-77),(.94,-4),(1,0)])
  roll=curve(u,[(0,0),(.17,-7),(.39,-19),(.63,-28),(.75,-25),(1,0)])
  tilt=curve(u,[(0,0),(.19,-9),(.4,-4),(.60,4),(.77,1),(.91,-6),(1,0)])
 elif frame>216:
  u=(frame-216)/76
  # Check the far side, pause, then turn back toward the plain.
  yaw=curve(u,[(0,0),(.19,49),(.32,53),(.49,4),(.68,-74),(.84,-72),(1,-53)])
  roll=curve(u,[(0,0),(.27,15),(.49,-1),(.72,-25),(.86,-26),(1,-14)])
  tilt=curve(u,[(0,0),(.18,-5),(.33,1),(.49,-8),(.72,3),(.85,-1),(1,-5)])
 else:return
 # Share the turn between the neck base and skull in rig space.
 # The climbing spine points up. Turn around that axis and nod the
 # muzzle down from its upward resting gaze, keeping the eyes near level.
 gaze=rot('z',yaw*1.14+roll*.82)@rot('x',abs(yaw)*.80+tilt)@rot('z',-yaw*.14)
 neck=Q().slerp(gaze,.38)
 a.turn('macaque_Neck_bone',neck)
 a.turn('macaque_Head_bone',gaze@neck.inverted())
 for j in range(1,8):
  a.turn('macaque_Tail_%d_bone'%j,rot('y',-yaw*.019+sin(u*tau-.41*j)*sin(u*pi)*1.6))

def monkey(a,t):
 a.sample(t);wave=tau*t
 a.edited.update(k for k,isq,*_ in a.channels if isq)
 a.moves.add('macaque_Pelvis_bone')
 for j in range(1,8):
  # Lift at the tail base and let the tip follow the pelvis with a phase delay.
  a.turn('macaque_Tail_%d_bone'%j,rot('x',[38,8,0,-11,-12,-8,-6][j-1]+2.4*sin(wave-j*.47))@rot('y',3*sin(wave-j*.37)))
 a.turn('macaque_Neck_bone',rot('x',-6+3*cos(2*wave)))
 a.turn('macaque_Head_bone',rot('y',4*sin(wave+.4))@rot('x',-2-2.5*cos(2*wave)))
 # Redistribute the high stepping motion of the original and soften the wrist swing.
 for side,sign in [('l',1),('r',-1)]:
  prefix='macaque_'+side+'_'
  upper,elbow,hand=[prefix+s+'_bone' for s in ['Humerus','Forearm','Hand']]
  w=a.pos(hand); palm=a.M(hand).to_quaternion()
  h=max(0,w.y-1.99)
  w.y+=.10*h;w.x+=sign*.54
  a.two(upper,elbow,hand,w,V((.32*sign,0,-1)))
  a.turn(hand,rot('x',-h*.45)@palm@a.M(hand).to_quaternion().inverted())

def gallop(a,t):
 # Preserve a flat sole on every foot instead of freezing the asymmetric
 # toe rotations at a point in the donor walk.
 a.sample(None)
 soles={k:rot('x',90)@a.M(k).to_quaternion() for k in a.nodes if k.endswith('_paw')}
 toes={k:a.q[k] for k in a.nodes if '_toe_' in k}
 a.sample(.10)
 a.q.update(toes)
 phase=tau*t
 # Four staggered footfalls. Gather, hind push, suspension, fore catch and recovery.
 rear='b_spine_bn_skn_01'
 a.move(rear,(1.5*sin(phase),-6-5*cos(phase-1.36)+2*cos(phase*2-.35),0))
 a.turn(rear,rot('x',4*sin(phase+.1)-1)@rot('y',3*sin(phase-1.2)))
 for i in range(2,6):a.turn('b_spine_bn_skn_0'+str(i),rot('x',-2.45*cos(phase-.26)-1.4*sin(phase)))
 for i in range(1,6):a.turn('b_neck_bn_skn_0'+str(i),rot('x',2.4*cos(phase)-.5))
 a.turn('b_head',rot('x',1+4*cos(phase-.5)))
 for i in range(1,13):
  a.turn('b_tail_%02d'%i,rot('x',(17 if i==1 else 0)+2.0*sin(phase-.51*i))@rot('y',2.5*cos(phase-.4*i)))
 # Keep the legs and each chain's original bone lengths. Elbows fold back, stifles forward.
 for front in [True,False]:
  for side,sign in [('L',1),('R',-1)]:
   stem='b_'+side+('_F_' if front else '_B_')
   j1,j2,j3,paw=[next(k for k in a.nodes if k.lower()==(stem+end).lower()) for end in ('leg_01','leg_02','leg_03','paw')]
   u=(t-(.585 if front else .085)-sign*(.065 if front else -.065))%1
   contact=.245
   # Forward is +Z. 300 source units per stride. Straight stance and a folded recovery.
   z=300*(contact/2-u)
   h=0;fold=0
   if u>contact:
    r=(u-contact)/(1-contact)
    z=-36.75*cos(pi*r)-(29 if front else 27)*sin(tau*r)
    h=(23 if front else 27)*sin(pi*r)**1.35
    fold=sin(pi*r)
   foot=V((sign*(19 if front else 17), (10.25 if front else 6.4)+h, (59 if front else -69)+z))
   if front:
    a.turn('b_'+side+'_scapula',rot('x',-z*.52))
   ankle=(a.pos(j3)-a.pos(paw)).length
   angle=radians((5 if front else -16)+(.42 if front else .44)*z+(-58 if front else 59)*fold)
   tip=V((0,-cos(angle)*ankle,sin(angle)*ankle))
   prev=soles[paw]
   a.two(j1,j2,j3,foot-tip,V((sign*.11,0,-1 if front else 1)))
   a.aim(j3,paw,tip)
   # Reserve space for the thigh against the pelvis when the paws swing underneath.
   # Distribute the remaining flexion over the two lower bones without stretching.
   upper=(a.pos(j2)-a.pos(j1)).normalized()
   limit=.30 if front else .655
   if upper.y>-limit:
    a.aim(j1,j2,V((sign*.025,-limit,(-1 if front else 1)*sqrt(1-limit*limit))))
    a.two(j2,j3,paw,foot,V((sign*.04,0,1 if front else -1)))
   a.turn(paw,rot('x',27*fold)@prev@a.M(paw).to_quaternion().inverted())
 # Include the base pose channels from the source walk so the new action is independent of any live mixer.
 a.edited.update(k for k,isq,*_ in a.channels if isq)
 a.moves.update(k for k,isq,*_ in a.channels if not isq)

def flight_feathers():
 # One sealed wing, including the primaries. Section j runs round the
 # wing chord in both Y and Z. Each tip is a short lobe of the edge, so
 # there are no slots between quills, even while the wing is folding.
 palette=['24222b','35313c','4b414b','9f4850','dc4a51','ed635f','f58477','f49b91','f5afa4','fac3b3']
 verts=[]; colours=[]; faces=[]; folded=[]
 rings=24; steps=48; half=steps//2
 for i in range(rings+1):
  u=i/rings
  outer=smooth((u-.48)/.34)
  width=(.172+.30*smooth(u*6.8)+.085*sin(pi*u))*(1-.136*u*u)
  for j in range(steps):
   k=min(j,steps-j)
   v=k/half
   upper=1 if j<=half else -1
   # Six broad overlapping vanes at the wrist. Keep their scalloped
   # outline confined to the outermost few centimetres. Round the nose
   # of each primary and let the trailing feathers finish a little sooner.
   vane=(.0,.72,1,.84)[k%4]
   notch=(1-vane)*(.092-.032*v)
   tip=1.299-.302*v**1.64-notch
   if k==0:tip-=.063
   if k==half:tip-=.072
   s=u*(1-.14*u*u*(1-u)*v)
   span=1.385*s+(tip-1.29)*s**2.35
   x=-.095+span
   # The leading edge sweeps back at the wrist. The upper and lower
   # surfaces meet around a rounded leading edge and thin trailing edge.
   lift=.10+.044*sin(pi*u)+.138*u**4
   sweep=.045-.052*sin(pi*u*2)-.248*u**2
   ripple=.5+.5*cos(tau*(u*7.75-.58*v))
   fringe=(.03*ripple*(1-outer)+.012*vane*outer)*v**5
   chord=width*v+fringe
   slope=.674+.045*sin(pi*u)+.112*u**4
   thick=upper*(.106-.064*u)*sqrt(4*v*(1-v))*(1-.8*v)*(1-.93*u**4)
   ridge=.008*(vane-.55)*outer+.009*ripple*(1-outer)*v
   bend=.043*sin(pi*v)*(1-.76*outer)+ridge+thick
   # The tips follow the angle of the wing and curl upward as a group.
   y=lift-slope*chord+bend-.033*v*u**4-.026*(1-vane)*u**6
   z=sweep-sqrt(1-slope*slope)*chord-.37*bend+.014*(1-vane)*u**6
   verts.append(tuple(round(q,4) for q in (x,y,z)))
   folded.append(tuple(round(q,4) for q in (
    .009+.027*sin(pi*u)+.66*thick+.012*v,
    .024-.115*u-.082*v+.56*thick,
    -.045-.387*span-.099*v)))
   # Paint the curve across the vane instead of banding entire rows.
   dark=smooth((v+.35*smooth((u-.096)*5.8)+.403*smooth((u-.44)*4.65)-.024*ripple-.559)/.145)
   dark*=smooth((u-.158+.069*v)*20)
   shade=(1-outer)*(.36+.97*ripple+.34*(1-u))+outer*(.11+.91*vane-.53*u**6)
   blush=8.84-4.45*v-3.35*smooth(u*2.4)+.35*upper*sin(pi*v)+.37*ripple*v
   paint=min(9,max(0,blush*(1-dark)+max(0,shade)*dark))
   lo=int(paint);hi=min(9,lo+1);f=paint-lo
   a,b=bytes.fromhex(palette[lo]),bytes.fromhex(palette[hi])
   tint=bytes(round(x+(y-x)*f) for x,y in zip(a,b)).hex()
   if tint not in palette:palette.append(tint)
   colours.append(palette.index(tint))
   if i:
    a=(i-1)*steps+j;b=(i-1)*steps+(j+1)%steps
    faces.extend([(a,a+steps,b),(b,a+steps,b+steps)])
 # Cap each chord section as a strip. A triangle fan would span the
 # notches, creating thin polygons across the silhouette.
 for k in range(half):
  a=k;b=k+1;c=steps-k-1;d=(steps-k)%steps
  for tri in [(a,b,c),(a,c,d)]:
   if len(set(tri))==3:
    faces.extend([tri,tuple(rings*steps+j for j in reversed(tri))])
 mesh=bpy.data.meshes.new('Rose coverts and primaries')
 mesh.from_pydata([(x,-z,y) for x,y,z in verts],[],faces)
 mesh.update()
 for p in mesh.polygons:p.use_smooth=True
 attr=mesh.color_attributes.new(name='Paint',type='FLOAT_COLOR',domain='POINT')
 for i,k in enumerate(colours):
  c=bytes.fromhex(palette[k]);attr.data[i].color_srgb=(*[x/255 for x in c],1)
 obj=bpy.data.objects.new('Wing profile in metres',mesh)
 bpy.context.scene.collection.objects.link(obj)
 obj.location=(2.7,0,1.5)
 obj.shape_key_add(name='Open')
 key=obj.shape_key_add(name='Tucked')
 for p,(x,y,z) in zip(key.data,folded):p.co=(x,-z,y)
 (out/'feathers.json').write_text(json.dumps({'v':verts,'rest':folded,'c':colours,'p':palette,'f':faces,'steps':steps,'rings':rings},separators=(',',':')))
 print('BAKED flight feathers',len(faces))

if __name__=='__main__':
 bird=Animal('flamingo_b','Idle');bird.bake('Spread',3.6,72,spread);flight_feathers();bird.save()
 if '--bird-only' not in sys.argv:
  primate=Animal('baboon','Walk');primate.bake('Stroll',1.04,40,monkey)
  primate.bake('Climb',10.66,292,watch);primate.save()
  cat=Animal('leopard','Walk');cat.bake('Gallop',.56,32,gallop);cat.save()
 print('RESULT',json.dumps({'ok':True,'version':bpy.app.version}))