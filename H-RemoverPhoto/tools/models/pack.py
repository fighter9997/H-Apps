# Usage: python pack.py <model.onnx> <out folder>
# Splits an fp32 ONNX model into a small graph + weights stored as int8 (per channel) or fp16; writes also the expanded model for checks.
import sys,json,numpy as np,onnx,hashlib,os
from onnx import numpy_helper as nh, TensorProto
src,dst=sys.argv[1],sys.argv[2]
m=onnx.load(src); os.makedirs(dst,exist_ok=True)
blob=bytearray(); idx=[]; off=0; seen={}; ren={}
G=m.graph; keep=[]
for t in G.initializer:
    a=nh.to_array(t)
    if a.dtype!=np.float32 or a.size<1024: keep.append(t); continue
    h=hashlib.sha1(a.tobytes()+str(a.shape).encode()).hexdigest()
    if h in seen: ren[t.name]=seen[h]; continue
    seen[h]=t.name
    e=dict(n=t.name,s=list(a.shape),o=off,b=int(a.size*4),p=len(blob))
    q=None; mk=None
    if a.ndim==4 and np.isneginf(a).any():
        B=a.max(axis=0); M=np.isneginf(a); assert (np.where(M,B[None],a)==B[None]).all() and (M==M[:,:1]).all()
        mk=np.packbits(M[:,0].reshape(-1)); bh=B.astype(np.float16)
        e.update(t='m'); blob+=bh.tobytes()
        while len(blob)%4: blob+=b'\0'
        e['m']=len(blob); blob+=mk.tobytes()
        while len(blob)%4: blob+=b'\0'
        r=np.where(M,-np.inf,bh.astype(np.float32)[None]).astype(np.float32); idx.append(e); off+=a.size*4
        n=TensorProto(name=t.name,data_type=1,dims=a.shape,data_location=TensorProto.EXTERNAL)
        for k,v in(('location','w.bin'),('offset',e['o']),('length',e['b'])): x=n.external_data.add(); x.key=k; x.value=str(v)
        keep.append(n); globals().setdefault('W',[]).append(r); continue
    if a.ndim>=2 and a.size>=4096 and np.isfinite(a).all():
        # per-row or per-column scale: pick the axis with the lower error
        best=None
        for ax in ([0,a.ndim-1] if a.ndim==2 else [0]):
            red=tuple(i for i in range(a.ndim) if i!=ax); s=np.abs(a).max(axis=red,keepdims=True)/127; s[s==0]=1
            qq=np.round(a/s).clip(-127,127).astype(np.int8); err=float(np.square(qq*s-a).sum()/max(np.square(a).sum(),1e-20))
            if best is None or err<best[0]: best=(err,ax,s,qq)
        err,ax,s,qq=best
        if err<2e-3: q=(ax,s,qq)
    if q:
        ax,s,qq=q; e.update(t='q',a=ax,k=int(s.size)); blob+=s.astype(np.float32).tobytes()+qq.tobytes(); r=(qq*s).astype(np.float32)
        while len(blob)%4: blob+=b'\0'
    else:
        h16=a.astype(np.float16); assert not np.isnan(h16).any(); e['t']='h'; blob+=h16.tobytes()
        while len(blob)%4: blob+=b'\0'
        r=h16.astype(np.float32)
    idx.append(e); off+=a.size*4
    n=TensorProto(name=t.name,data_type=1,dims=a.shape,data_location=TensorProto.EXTERNAL)
    for k,v in(('location','w.bin'),('offset',e['o']),('length',e['b'])): x=n.external_data.add(); x.key=k; x.value=str(v)
    keep.append(n)
    globals().setdefault('W',[]).append(r)
for n in G.node:
    for i,x in enumerate(n.input):
        if x in ren: n.input[i]=ren[x]
del G.initializer[:]; G.initializer.extend(keep)
open(dst+'/graph.onnx','wb').write(m.SerializeToString()); open(dst+'/weights.pack','wb').write(blob)
json.dump(dict(size=off,tensors=idx),open(dst+'/index.json','w'),separators=(',',':'))
with open(dst+'/w.bin','wb') as f:
    for r in W: f.write(r.tobytes())
print(dst,'graph',os.path.getsize(dst+'/graph.onnx')/1e6,'pack',len(blob)/1e6,'fp32',off/1e6,'dups',len(ren),'q',sum(e['t']=='q' for e in idx),'h',sum(e['t']=='h' for e in idx), 'h MB',sum(e['b']/2 for e in idx if e['t']=='h')/1e6)
