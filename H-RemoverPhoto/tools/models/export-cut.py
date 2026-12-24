# BiRefNet lite (MIT) to ONNX.
import sys,re,os,torch,onnx,onnxslim
# Usage: python export-cut.py <BiRefNet repo> <BiRefNet-general-bb_swin_v1_tiny weights .pth> <512|384> <out.onnx>
_,repo,weights,sz,out=sys.argv; sz=int(sz)
sys.path.insert(0,repo)
from config import Config
from models.birefnet import BiRefNet
m=BiRefNet(bb_pretrained=False)
sd=torch.load(weights,map_location='cpu',weights_only=True)
m.load_state_dict({re.sub(r'^squeeze_(\d)',r'squeeze_module.\1',k.replace('_orig_mod.','').replace('module.','')):v for k,v in sd.items()}); m.eval()
class W(torch.nn.Module):
    def __init__(s,m): super().__init__(); s.m=m
    def forward(s,input_image): return s.m(input_image)[-1]
with torch.no_grad(): torch.onnx.export(W(m).eval(),(torch.randn(1,3,sz,sz),),out+'.raw',input_names=['input_image'],output_names=['output_image'],opset_version=22,dynamo=True,external_data=False)
g=onnx.load(out+'.raw')
try: g=onnxslim.slim(g)
except Exception as e: print('slim failed',e)
onnx.save(g,out); os.remove(out+'.raw')
import collections; print(collections.Counter(n.op_type for n in g.graph.node)); print(os.path.getsize(out)/1e6)
