# 各モデルを三角形の配列にして npz へ（骨入りは今の姿勢で固める・重いものは減らす）
import bpy,sys,traceback,math,numpy as np
W=r"C:\Users\takam\AppData\Local\Temp\claude\s\787213753801\scratchpad\msw"
k=sys.argv[-1]; L=open(W+"\\prep_"+k+".log","w",encoding="utf-8")
RAT={"sinanju":{"RED_Parts":.085,"GREY_PARTS":.09,"WHITE_Parts":.5,"Yellow_parts":.022,"BLACK_GOLD_PARTS":.09,"lambert1":.07,"GOLD_Emblems":.03,"Monoeye":.05},"gouf":None}
try:
    bpy.ops.wm.open_mainfile(filepath=W+"\\"+k+".blend")
    for o in list(bpy.data.objects):
        if o.name=="Icosphere": bpy.data.objects.remove(o)
    dg=bpy.context.evaluated_depsgraph_get(); out=[]; mats=[]
    obs=[o for o in bpy.data.objects if o.type=="MESH"]
    for oi,o in enumerate(obs):
        me=bpy.data.meshes.new_from_object(o.evaluated_get(dg),preserve_all_data_layers=True,depsgraph=dg); me.transform(o.evaluated_get(dg).matrix_world.copy())
        if not len(me.polygons): continue
        if k in RAT:
            import bmesh
            t=bpy.data.objects.new("t%d"%oi,me); bpy.context.scene.collection.objects.link(t)
            bm=bmesh.new(); bm.from_mesh(me); s=max((max(v.co[i] for v in bm.verts)-min(v.co[i] for v in bm.verts)) for i in range(3)); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=s*1e-5); bmesh.ops.triangulate(bm,faces=bm.faces)
            n=len(bm.faces); bm.to_mesh(me); bm.free()
            r=RAT[k][me.materials[0].name] if RAT[k] else (min(1,max(.12,(150/n)**.55)))
            if r<1:
                d=t.modifiers.new("d","DECIMATE"); d.ratio=r; d.use_collapse_triangulate=True
                dg2=bpy.context.evaluated_depsgraph_get(); me=bpy.data.meshes.new_from_object(t.evaluated_get(dg2),depsgraph=dg2)
            if me.has_custom_normals:
                bpy.context.view_layer.objects.active=t
                a=me.attributes.get("custom_normal"); 
                if a: me.attributes.remove(a)
            me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(38))
        me.calc_loop_triangles(); T=me.loop_triangles; nt=len(T)
        lp=np.zeros(nt*3,'i4'); T.foreach_get("loops",lp); vi=np.zeros(nt*3,'i4'); T.foreach_get("vertices",vi)
        co=np.zeros(len(me.vertices)*3,'f4'); me.vertices.foreach_get("co",co); co=co.reshape(-1,3)
        no=np.zeros(len(me.loops)*3,'f4'); me.corner_normals.foreach_get("vector",no); no=no.reshape(-1,3)
        uv=np.zeros(len(me.loops)*2,'f4')
        if me.uv_layers.active: me.uv_layers.active.data.foreach_get("uv",uv)
        uv=uv.reshape(-1,2); mi=np.zeros(nt,'i4'); T.foreach_get("material_index",mi)
        mm=[]
        for m in (me.materials or [None]):
            n=m.name if m else "none"
            if n not in mats: mats.append(n)
            mm.append(mats.index(n))
        out.append((co[vi].reshape(-1,3,3),no[lp].reshape(-1,3,3),uv[lp].reshape(-1,3,2),np.array(mm)[mi],np.full(nt,oi)))
    A=[np.concatenate([q[i] for q in out]) for i in range(5)]
    info=[]
    for n in mats:
        m=bpy.data.materials.get(n); r=[n]
        if m and m.use_nodes:
            for x in m.node_tree.nodes:
                if x.type=="BSDF_PRINCIPLED": r+=[tuple(round(v,3) for v in x.inputs["Base Color"].default_value),round(x.inputs["Metallic"].default_value,2),round(x.inputs["Roughness"].default_value,2)]
                if x.type=="TEX_IMAGE" and x.image: r.append((x.image.name,tuple(x.image.size),[l.to_node.type+":"+l.to_socket.name for l in x.outputs[0].links]))
        info.append(r); print(r,file=L)
    np.savez_compressed(W+"\\"+k+".npz",V=A[0],N=A[1],U=A[2],M=A[3],O=A[4],mats=np.array(mats),objs=np.array([o.name for o in obs]))
    import os
    if k!="sinanju":
        os.makedirs(W+"\\tex\\"+k,exist_ok=True)
        for i in bpy.data.images:
            if i.size[0]: 
                i.file_format="PNG"; i.filepath_raw=W+"\\tex\\"+k+"\\"+i.name.replace("/","_")+".png"; i.save()
    V=A[0].reshape(-1,3); print("tris",len(A[0]),V.min(0),V.max(0),"uv",A[2].min((0,1)),A[2].max((0,1)),file=L); print("OK",file=L)
except Exception: traceback.print_exc(file=L)
L.close()
