from pathlib import Path
import sys, json, subprocess, shutil
out=Path(sys.argv[1]).resolve();out.mkdir()
root=out/'app'
shutil.copytree('examples/clean',root)
shutil.copyfile('package-lock.json',root/'package-lock.json')
(root/'package.json').write_text('{"private":true,"workspaces":["packages/*"]}\n')
summary=[]
for name,flags in [('current',[]),('legacy',['--compat','v0.1'])]:
 file=out/(name+'.json')
 cmd=['node','dist/src/cli.js','verify',str(root),'--clock','2026-12-13T00:00:00.000Z','--json',str(file),'--sarif',str(out/(name+'.sarif')),*flags]
 r=subprocess.run(cmd,capture_output=True,timeout=35)
 print(json.dumps(cmd),flush=True)
 for stream in ['stdout','stderr']:(out/(name+'.'+stream)).write_bytes(getattr(r,stream))
 (out/(name+'.exit')).write_text(str(r.returncode)+'\n')
 doc=json.loads(file.read_bytes())
 summary.append((name,r.returncode,doc['verdict'],doc['authoritative']))
print(summary)
assert all(code==2 and verdict['kind']=='Inconclusive' and not auth for name,code,verdict,auth in summary)
