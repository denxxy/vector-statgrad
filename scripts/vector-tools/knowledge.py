"""Build the course and FIPI index offline. No pupil data is indexed."""
import json, sqlite3, re, atexit
from pathlib import Path
import numpy as np
import onnxruntime as ort
from tokenizers import Tokenizer
from qdrant_client import QdrantClient, models

options = ort.SessionOptions()
options.intra_op_num_threads = 3
options.inter_op_num_threads = 1
model = ort.InferenceSession('embedding/model_quantized.onnx', sess_options=options, providers=['CPUExecutionProvider'])
tokenizer = Tokenizer.from_file('embedding/tokenizer.json')
tokenizer.enable_truncation(max_length=144)
tokenizer.enable_padding(pad_id=1,pad_token='<pad>')
index = QdrantClient(path='state/course-db')
atexit.register(index.close)
collection = 'materials'

def embed(texts):
    tokens = tokenizer.encode_batch(texts)
    inputs = {k:np.asarray([getattr(t,v) for t in tokens], dtype=np.int64)
              for k,v in [('input_ids','ids'), ('attention_mask','attention_mask'), ('token_type_ids','type_ids')]}
    hidden = model.run(None,{k.name:inputs[k.name] for k in model.get_inputs()})[0]
    mask = inputs['attention_mask'][:,:,None]
    return (hidden * mask).sum(1) / mask.sum(1)

def retrieve(question, exam=False):
    flt = None if exam else models.Filter(must=[models.FieldCondition(key='course',match=models.MatchValue(value=True))])
    hits = index.query_points(collection,query=embed(['query: '+question])[0].tolist(),query_filter=flt,limit=50).points
    stems={w[:6] for w in re.findall('[а-яё]{3,}',question.lower()) if w not in ('как','что','решить','решать','найти','объясни','пример','задача','егэ','фипи')}
    def rank(hit):
        item=hit.payload
        title=item['title'].lower()
        body=item['text'].lower()
        return hit.score + sum(.042 if s in title else .024 if s in body else 0 for s in stems)
    hits=sorted(hits,key=rank,reverse=True)[:2]
    return [dict(hit.payload,score=round(rank(hit),4)) for hit in hits]

def build():
    items = [dict(doc, course=True) for doc in json.loads(Path('course.json').read_text())]
    with sqlite3.connect('file:knowledge.sqlite?mode=ro', uri=True) as db:
        for subject,file,page,url,body,verify in db.execute("""SELECT s.label,p.file,p.printed,p.origin,p.text,p.verify
              FROM passages p JOIN subjects s ON p.subject=s.id WHERE length(p.text)>50 AND p.kind != 'bank'"""):
            text=' '.join(body.split())
            items.append(dict(title=subject+' · '+file,text=text[:920],source=f'ФИПИ · {file}, стр. {page}',url=url,
                              verify=bool(verify),course=False))
    if index.collection_exists(collection):
        index.delete_collection(collection)
    index.create_collection(collection,vectors_config=models.VectorParams(size=384,distance=models.Distance.COSINE))
    for start in range(0,len(items),16):
        batch=items[start:start+16]
        vectors=embed(['passage: '+d['title']+' '+d['text'] for d in batch])
        index.upsert(collection,points=[models.PointStruct(id=start+i,vector=v.tolist(),payload=d)
                                        for i,(v,d) in enumerate(zip(vectors,batch))])
        if start%320==0: print('indexed',start,len(items),flush=True)
    print('total',index.count(collection).count)
    for question in ['Как найти НОД двух чисел?', 'Как решать квадратные уравнения?', 'Привет как дела']:
        print([(i['title'],i['score']) for i in retrieve(question)])

if __name__ == '__main__':
    build()
