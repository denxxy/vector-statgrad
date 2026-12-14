"""Outbound, authenticated job runner. No public ports and no execution of user code."""
import base64, json, os, re, subprocess, sys, tempfile, time
from pathlib import Path
from urllib.parse import urlparse
import requests
from calculus import compute
from knowledge import retrieve

def check(text):
    # Keep offsets in UTF-16 for the JS client. Only accept unambiguous corrections.
    data=requests.post('http://127.0.0.1:18081/v2/check',data={'language':'ru','text':text},timeout=3).json()
    edits=[]
    for item in data.get('matches',[]):
        rule=item['rule']['id']
        options=item['replacements']
        if len(options)!=1 or rule not in {'WORD_REPEAT_RULE','MORFOLOGIK_RULE_RU_RU','COMMA_PARENTHESIS_WHITESPACE','RU_COMMA_PARENTHESIS_WHITESPACE'}: continue
        edits.append([item['offset'],item['length'],options[0]['value']])
    return edits[:24]

def web(query):
    if len(query)>200 or not re.fullmatch(r'[\w\s.,—–+():?«»"№%-]+',query): return []
    response=requests.get('http://127.0.0.1:18888/search',headers={'X-Real-IP':'127.0.0.1'},params={'q':query,'format':'json','language':'ru','safesearch':2},timeout=9)
    results=[]
    for item in response.json().get('results',[]):
        url=item.get('url','')
        if urlparse(url).scheme!='https' or len(url)>512: continue
        results.append(dict(source=item.get('title','')[:94],text=(item.get('content') or '')[:430],url=url))
        if len(results)==4: break
    return results

def animate(data):
    with tempfile.TemporaryDirectory(dir='state') as folder:
        target=Path(folder,'plot.mp4').absolute()
        subprocess.run([sys.executable,'lesson.py',str(target)],input=json.dumps(data).encode(),timeout=17,
                       check=True,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
        if target.stat().st_size>420000: raise ValueError()
        return base64.b64encode(target.read_bytes()).decode()

def run(job):
    kind=job['kind']
    text=job['text'][:10000]
    if kind=='check': return {'edits':check(text)}
    if kind=='web': return {'docs':web(text)}
    if kind not in ('auto','study','plot','animate','math'): raise ValueError()
    data=compute(text) if kind!='study' else {}
    result={'math':data}
    if kind=='animate' and 'coefficients' in data:
        try: result['movie']=animate(data)
        except Exception as err: print('animation',type(err).__name__,flush=True)
    if kind=='study' or (kind=='auto' and not data):
        docs=retrieve(text,kind=='study' or bool(re.search(r'егэ|фипи',text,re.I)))
        result['docs']=[d for d in docs if d['score']>=.872 or kind=='study']
    return result

def work():
    url='https://vector.zerogg.ru/internal/study-tools'
    session=requests.Session()
    session.headers.update({'Authorization':'Bearer '+Path('state/key').read_text().strip()})
    while True:
        try:
            r=session.post(url,json={},timeout=30,allow_redirects=False)
            if r.status_code==204: continue
            r.raise_for_status()
            job=r.json()
            try: result=run(job)
            except Exception as err:
                print(job.get('kind'),type(err).__name__,flush=True)
                result={'failed':True}
            session.post(url,json={'id':job['id'],'result':result},timeout=8,allow_redirects=False).raise_for_status()
        except Exception as err:
            print('sync',type(err).__name__,flush=True)
            time.sleep(4)

if __name__=='__main__': work()
