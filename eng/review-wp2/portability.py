from pathlib import Path
import sys,subprocess,shutil,json,hashlib
wd=Path.cwd()
out=Path(sys.argv[1]).resolve()
out.mkdir()
cli=wd/'dist/src/cli.js'
sums=[]
def load(file):return json.loads(file.read_bytes())
def write(file,d):file.write_text(d if isinstance(d,str) else json.dumps(d,indent=2)+'\n')
def scan(parent,kind,name):
 root=parent/'application'
 shutil.copytree(wd/'examples/clean',root)
 shutil.copyfile(wd/'package-lock.json',root/'package-lock.json')
 config=root/'tsconfig.json'
 if kind=='sibling-reference':write(config,{**load(config),'references':[{'path':'../missing'}]})
 if kind=='ancestor-config':
  config.unlink()
  write(parent/'tsconfig.json',{'include':['nothing/**/*.ts']})
 if kind=='clean':
  write(root/'src/domain/probes.ts','export const first: any = 0; export const second: any = 0;\n')
 (root/'tools').mkdir()
 file=out/(name+'.json')
 sarif=out/(name+'.sarif')
 cmd=['node',str(cli),'scan','../src/domain/../..','--clock','2026-12-13T00:00:00.000Z','--json',str(file),'--sarif',str(sarif)]
 r=subprocess.run(cmd,cwd=root/'tools',capture_output=True,timeout=30)
 for stream in ['stdout','stderr']:(out/(name+'.'+stream)).write_bytes(getattr(r,stream))
 (out/(name+'.exit')).write_text(str(r.returncode)+'\n')
 with (out/'commands.jsonl').open('a') as f:f.write(json.dumps(dict(name=name,cwd=str(root/'tools'),argv=cmd,actual=r.returncode))+'\n')
 assert file.exists() and sarif.exists()
 doc=load(file)
 assert doc['artifacts']['sarifDigest']==hashlib.sha256(sarif.read_bytes()).hexdigest()
 leaks=[p.name for p in (file,sarif) if str(parent).encode() in p.read_bytes()]
 return doc,sarif.read_bytes(),file.read_bytes(),leaks
for kind in ['clean','sibling-reference','ancestor-config']:
 first,sa,ja,la=scan(out/'short'/kind,kind,kind+'-a')
 second,sb,jb,lb=scan(out/'longer tree'/'root'/'sub'/kind,kind,kind+'-b')
 row=dict(name=kind,verdict=first['verdict']['kind'],jsonEqual=ja==jb,sarifEqual=sa==sb,leaks=la+lb,findings=len(first['findings']))
 if kind=='clean':
  f1=[f['fingerprint'] for f in first['findings']];f2=[f['fingerprint'] for f in second['findings']]
  assert len(set(f1))==2 and f1==f2
 print(row,flush=True);sums.append(row)
write(out/'summary.json',sums)
sys.exit(0 if all(r['jsonEqual'] and r['sarifEqual'] and not r['leaks'] for r in sums) else 1)
