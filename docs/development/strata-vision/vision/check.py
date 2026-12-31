import json,base64,sys,time,urllib.request,urllib.error,os,subprocess
from pathlib import Path
cfg=json.load(open('gateway'))
url=cfg['url'].rstrip('/')
if not url.endswith('/v1'):url+='/v1'
def ask(files,prompt,long=False):
 items=[]
 if long:
  items=[dict(role='user',content='Use prefix ORBIT for my next visual report.'),dict(role='assistant',content='Noted.')]
  for i in range(42):
   items.extend([dict(role='user',content=f'Item {i}. '+'A delivery vehicle was waiting outside the station. '*9),dict(role='assistant',content='Logged.')])
 seg=[]
 for f in files:
  data=base64.b64encode(Path(f).read_bytes()).decode()
  seg.append(dict(type='image_url',image_url=dict(url='data:image/'+('jpeg' if f.endswith('jpg') else 'png')+';base64,'+data)))
 seg.append(dict(type='text',text=prompt))
 items.append(dict(role='user',content=seg))
 body=dict(model='local-gguf',messages=items,temperature=0.1,reasoning_effort='low',max_tokens=384,stream=False)
 start=time.monotonic()
 try:
  r=json.load(urllib.request.urlopen(urllib.request.Request(url+'/chat/completions',data=json.dumps(body).encode(),headers={'Authorization':'Bearer '+cfg['key'],'Content-Type':'application/json'}),timeout=170))
  return dict(answer=r['choices'][0]['message'].get('content'),usage=r.get('usage'),elapsed=round(time.monotonic()-start,3))
 except urllib.error.HTTPError as ex:return dict(error=ex.read().decode()[:350],status=ex.code)
cases={'photo':(['photo.jpg'],'Describe the scene and colors in one short sentence.'),'text':(['text.png'],'Transcribe both lines verbatim.'),'desktop':(['desktop.png'],'What is the round object at upper right and what does the dialog at lower right say?'),'app':(['app.png'],'Give the app name and the greeting in the center.'),'multi':(['photo.jpg','text.png'],'Describe the first image briefly, then transcribe the second.'),'long':(['text.png'],'Use my original prefix, then transcribe both lines of this picture.',True)}
if __name__=='__main__':
 for k in sys.argv[1:] or cases:
  print(json.dumps(dict(task=k,**ask(*cases[k])),ensure_ascii=False),flush=True)
