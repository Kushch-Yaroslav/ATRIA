import json,statistics,sys
from pathlib import Path
def records(m,s):return list(map(json.loads,open(s+'-'+m+'.jsonl')))
def stats(rows):
 total=lambda k:sum(r[k] for r in rows)
 return [f"{total('ok')}/{len(rows)}",total('calls'),total('tokens'),round(total('seconds'),2),total('errors'),total('repeats'),total('images'),max(r['ram_mib']for r in rows),max(r['vram_mib'] for r in rows)]
if __name__=='__main__':
 print('| Модель | Режим | Сборка | Успех | Вызовы | Токены | Секунды | Ошибки | Повторы | Кадры | Δ RAM | Δ VRAM |')
 print('|---|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|')
 for model in ['qwen','muse']:
  for mode,title in [('text','Текст'),('visual','Зрение'),('hybrid','Гибрид'),('all','Всего')]:
   for variant in ['before','after']:
    rows=records(model,variant)
    assert len(rows)==15 and all(len(r['usage'])>0 for r in rows)
    sel=[r for r in rows if mode=='all' or r['mode']==mode]
    print('| '+' | '.join(map(str,[model.capitalize(),title,'до' if variant=='before' else 'после',*stats(sel)]))+' |')
