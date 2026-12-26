import bpy,bmesh,math,numpy as np,traceback
W=r"C:\Users\takam\AppData\Local\Temp\claude\s\787213753801\scratchpad\msw"; L=open(W+r"\gouf_e.log","w")
try:
    d=np.load(W+r"\gouf_in.npz"); labs=d["labs"]; A=[[] for _ in range(5)]
    for i,l in enumerate(labs):
        V=d["V%d"%i]; U=d["U%d"%i]; n=len(V); V=np.stack([V[...,0],-V[...,2],V[...,1]],-1) # glTF→Blender
        me=bpy.data.meshes.new("m"); me.from_pydata(V.reshape(-1,3).tolist(),[],np.arange(n*3).reshape(-1,3).tolist()); uv=me.uv_layers.new(); uv.data.foreach_set("uv",U.reshape(-1).astype("f4"))
        bm=bmesh.new(); bm.from_mesh(me); bmesh.ops.remove_doubles(bm,verts=bm.verts,dist=2e-5); bm.to_mesh(me); n=len(bm.faces); bm.free()
        o=bpy.data.objects.new("o",me); bpy.context.scene.collection.objects.link(o)
        r=min(1,max(.1,(110/max(n,1))**.55))
        if "Haed" in l and n>5000: r=.13
        if r<1: m=o.modifiers.new("d","DECIMATE"); m.ratio=r; m.use_collapse_triangulate=True
        me=bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get())); me.shade_smooth(); me.set_sharp_from_angle(angle=math.radians(38)); me.calc_loop_triangles()
        T=me.loop_triangles; k=len(T)
        if not k: continue
        lp=np.array([t.loops[:] for t in T]); vi=np.array([t.vertices[:] for t in T]); co=np.array([v.co[:] for v in me.vertices]); no=np.array([c.vector[:] for c in me.corner_normals]); u=np.array([x.uv[:] for x in me.uv_layers.active.data])
        for q,x in zip(A,(co[vi],no[lp],u[lp],np.full(k,int(d["m%d"%i])),np.full(k,i))): q.append(x)
    A=[np.concatenate(q) for q in A]; np.savez_compressed(W+r"\gouf.npz",V=A[0],N=A[1],U=A[2],M=A[3],O=A[4],mats=d["mats"],objs=labs); v=A[0].reshape(-1,3); print(len(A[0]),v.min(0),v.max(0),"OK",file=L)
except Exception: traceback.print_exc(file=L)
L.close()
