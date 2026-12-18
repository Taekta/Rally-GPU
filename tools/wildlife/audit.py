import bpy,json,re,math
from pathlib import Path
from mathutils import Vector
root=Path.cwd()
def xyz(v):return [round(x,5) for x in v]
def load(f):
 bpy.ops.wm.read_factory_settings(use_empty=True)
 bpy.context.scene.render.fps=30
 bpy.ops.import_scene.gltf(filepath=str(f),bone_heuristic='BLENDER',guess_original_bind_pose=False)
 return max((o for o in bpy.context.scene.objects if o.type=='ARMATURE'),key=lambda o:len(o.data.bones))
def action(rig,part):
 ad=rig.animation_data
 for track in ad.nla_tracks: track.mute=True
 a=next(a for a in bpy.data.actions if part.lower() in a.name.lower())
 ad.action=a;ad.action_slot=a.slots[0]
 bpy.context.scene.frame_set(0)
 return a
if __name__=='__main__':
 for file in sorted((root/'public/models/animals').glob('*.glb')):
  rig=load(file)
  objs=[o for o in bpy.context.scene.objects if o.type=='MESH']
  print('AUDIT',file.stem,sum(len(o.data.loop_triangles) for o in objs),'tris',len(rig.data.bones),'bones',[(i.name[:12],*i.size) for i in bpy.data.images if i.size[0]],len(bpy.data.actions),'actions')
  if file.stem not in ['baboon','flamingo_b','leopard']:continue
  print('CLIPS',[(a.name,list(a.frame_range)) for a in bpy.data.actions])
  a=action(rig,'Idle' if file.stem=='flamingo_b' else 'Walk')
  print('ARM',rig.name,xyz(rig.matrix_world.translation),xyz(rig.matrix_world.to_scale()))
  for p in rig.pose.bones:
   if re.search('inger|oll|Pinky|Middle|Thumb|Ring|Lip|Eye|_r_|nub|_FK|_IK',p.name): continue
   print('BONE',p.name,p.parent and p.parent.name,xyz(rig.matrix_world@p.head))
  if file.stem=='baboon':
   for i in range(17):
    bpy.context.scene.frame_set(int(a.frame_range[1]*i/16))
    print('STEP',i,*[xyz(rig.matrix_world@b.head) for b in rig.pose.bones if re.search('_(Hand|Foot)_bone$',b.name)])
 print('RESULT',json.dumps({'blender':bpy.app.version,'ok':True}))