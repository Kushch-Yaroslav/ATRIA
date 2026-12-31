from bench import *
import base64
out=Path(os.environ['RES'])/'browser'
start()
pages['long']='<label>City<input type=text></label><div style="height:1600px">Top</div>'+pages['canvas']
assert nav('long')['ok']
time.sleep(.5)
print('ax:',str(call('read',accessibility=True))[:260])
vision(True)
for name,args in [('viewport',{}),('element',dict(selector='canvas')),('full',dict(full_page=True,max_edge=850)),('crop',dict(x=1,y=1,width=160,height=95))]:
 r=call('screenshot',**args)
 print(name,[(x['type'],x.get('text','')[:160]) for x in r['content']],flush=True)
 for x in r['content']:
  if x['type']=='image':(out/(sys.argv[1]+'-'+name+'.jpg')).write_bytes(base64.b64decode(x['data']))
vision(False)
assert all(call('screenshot',**a).get('isError') for a in [{},{'full_page':True},{'selector':'canvas'}])
