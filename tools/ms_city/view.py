# npz（または骨ごとに色分け）を 3 方向から描く: view.py key [label.npy]
import bpy,sys,math,numpy as np,os,traceback,glob
W=r"C:\Users\takam\AppData\Local\Temp\claude\s\787213753801\scratchpad\msw"; k=sys.argv[-1]; L=open(W+"\\view_"+k+".log","w")
try:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    d=np.load(W+"\\"+k+".npz"); V=d["V"]; n=len(V); lab=np.load(W+"\\"+k+"_lab.npy") if os.path.exists(W+"\\"+k+"_lab.npy") else d["M"]
    me=bpy.data.meshes.new("m"); me.from_pydata(V.reshape(-1,3).tolist(),[],np.arange(n*3).reshape(-1,3).tolist()); rng=np.random.RandomState(5); C=rng.rand(400,3)*.85+.12
    a=me.color_attributes.new("c","FLOAT_COLOR","CORNER"); c=np.ones((n*3,4)); c[:,:3]=np.repeat(C[lab%400],3,0); a.data.foreach_set("color",c.reshape(-1).astype("f4")); me.color_attributes.active_color=a
    o=bpy.data.objects.new("o",me); sc=bpy.context.scene; sc.collection.objects.link(o); P=V.reshape(-1,3); lo,hi=P.min(0),P.max(0); ce=(lo+hi)/2; R=(hi-lo).max()
    sc.render.engine="BLENDER_WORKBENCH"; sc.display.shading.color_type="VERTEX"; sc.display.shading.show_cavity=True; sc.render.resolution_x=sc.render.resolution_y=1000; sc.world=bpy.data.worlds.new("w"); sc.render.film_transparent=True
    cam=bpy.data.cameras.new("c"); cam.type="ORTHO"; cam.ortho_scale=R*1.04; cam.clip_end=R*10; cam.clip_start=R*.01; co=bpy.data.objects.new("c",cam); sc.collection.objects.link(co); sc.camera=co
    f=180 if k=="fau" else 0
    for nm,ang in (("f",f),("s",90+f),("b",180+f)):
        t=math.radians(ang); co.location=(ce[0]+math.sin(t)*R*3,ce[1]-math.cos(t)*R*3,ce[2]); co.rotation_euler=(math.pi/2,0,t); sc.render.filepath=W+"\\v_"+k+"_"+nm+".png"; bpy.ops.render.render(write_still=True)
    print("OK",lo,hi,file=L)
except Exception: traceback.print_exc(file=L)
L.close()
