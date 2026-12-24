"""Persistent, local BGE encoder. Stdin/stdout stay on the host."""
import sys,json,base64
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer

opt=ort.SessionOptions()
opt.intra_op_num_threads=4
opt.inter_op_num_threads=1
session=ort.InferenceSession('.local/bge/model_quantized.onnx',opt,providers=['CPUExecutionProvider'])
tokens=Tokenizer.from_file('.local/bge/tokenizer.json')
tokens.enable_truncation(max_length=256)
tokens.enable_padding()
for line in sys.stdin:
    try:
        batch=tokens.encode_batch(json.loads(line))
        inputs={key:np.asarray([getattr(x,attr) for x in batch],dtype=np.int64)
                for key,attr in [('input_ids','ids'),('token_type_ids','type_ids'),('attention_mask','attention_mask')]}
        vectors=session.run(None,inputs)[0][:,0,:].copy()
        vectors/=np.maximum(np.linalg.norm(vectors,axis=1,keepdims=True),1e-9)
        print(json.dumps([base64.b64encode(v.astype('<f4')).decode() for v in vectors]),flush=True)
    except Exception as e:
        print(type(e).__name__,str(e)[:90],file=sys.stderr,flush=True)
        print('null',flush=True)
