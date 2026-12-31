from check import ask
import json,time,concurrent.futures
a=time.monotonic()
def run(req):
 row=ask(*req)
 row['finished_at']=round(time.monotonic()-a,3)
 return row
with concurrent.futures.ThreadPoolExecutor(2) as pool:
 results=list(pool.map(run,[(['text.png'],'Read the two lines.'),(['app.png'],'What is the app name and the greeting in the center?')]))
print(json.dumps(dict(total=round(time.monotonic()-a,3),responses=results)))
