import sys,zipfile,pickle,io,torch,numpy as np,onnx,onnxslim,os
# MI-GAN (MIT) and Real-ESRGAN general x4 v3 (BSD-3) to ONNX.
# Usage: python export-aux.py <MI-GAN repo> <migan_traced.pt> <realesr-general-x4v3.pth> <out folder>
_,repo,migan,realesr,dst=sys.argv
sys.path.insert(0,repo)
z=zipfile.ZipFile(migan); root=z.namelist()[0].split('/')[0]
class Stub:
    def __init__(s,*a,**k): pass
    def __setstate__(s,d): s.__dict__.update(d if isinstance(d,dict) else {})
DT={'FloatStorage':torch.float32,'LongStorage':torch.int64,'HalfStorage':torch.float16,'BoolStorage':torch.bool,'IntStorage':torch.int32,'DoubleStorage':torch.float64}
class U(pickle.Unpickler):
    def find_class(s,m,n):
        if n=='_rebuild_tensor_v2': return lambda st,off,size,stride,*a: torch.as_strided(st,size,stride,off).clone()
        if m=='collections': return dict
        if m.startswith('__torch__'): return type(n,(Stub,),{})
        if m=='torch' and n.endswith('Storage'): return n
        return lambda *a,**k: a[0] if a else None
    def persistent_load(s,p): return torch.frombuffer(bytearray(z.read(f'{root}/data/{p[2]}')),dtype=DT[p[1] if isinstance(p[1],str) else p[1].__name__])
o=U(io.BytesIO(z.read(root+'/data.pkl'))).load(); sd={}
def walk(o,p=''):
    for k,v in o.__dict__.items():
        if torch.is_tensor(v): sd[p+k]=v
        elif isinstance(v,Stub): walk(v,p+k+'.')
walk(o); print(len(sd),sum(v.numel() for v in sd.values())/1e6)
from lib.model_zoo.migan_inference import Generator
G=Generator(resolution=512); want=G.state_dict(); print(len(want),[k for k in want if k not in sd][:5],[k for k in sd if k not in want][:5])
G.load_state_dict({k:sd[k] for k in want if k in sd},strict=False); G.eval()
def exp(m,x,out):
    with torch.no_grad(): torch.onnx.export(m,x,out,input_names=['input'],output_names=['output'],opset_version=18,dynamo=True,external_data=False)
    onnx.save(onnxslim.slim(onnx.load(out)),out); print(out,os.path.getsize(out)/1e6)
exp(G,(torch.randn(1,4,512,512),),dst+'/migan_512.onnx')
import torch.nn as nn, torch.nn.functional as F
class SR(nn.Module):
    def __init__(s):
        super().__init__(); s.body=nn.ModuleList([nn.Conv2d(3,64,3,1,1),nn.PReLU(64)])
        for _ in range(32): s.body+= [nn.Conv2d(64,64,3,1,1),nn.PReLU(64)]
        s.body.append(nn.Conv2d(64,48,3,1,1)); s.up=nn.PixelShuffle(4)
    def forward(s,x):
        o=x
        for b in s.body: o=b(o)
        return s.up(o)+F.interpolate(x,scale_factor=4,mode='nearest')
S=SR(); S.load_state_dict(torch.load(realesr,map_location='cpu')['params']); S.eval()
exp(S,(torch.randn(1,3,192,192),),dst+'/sr_192.onnx')
