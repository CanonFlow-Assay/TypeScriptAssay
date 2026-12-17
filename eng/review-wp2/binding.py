"""Run from a built WP2 checkout with a fresh external evidence directory."""
from pathlib import Path
import sys,json,shutil,hashlib,subprocess
wd=Path.cwd()
out=Path(sys.argv[1]).resolve()
out.mkdir()
cli=wd/'dist/src/cli.js'
results=[]
def run(name,*args):
    cmd=['node',str(cli),*map(str,args)]
    p=subprocess.run(cmd,capture_output=True,timeout=35)
    for stream in ['stdout','stderr']:
        (out/(name+'.'+stream)).write_bytes(getattr(p,stream))
    with (out/'commands.jsonl').open('a') as fh:
        fh.write(json.dumps(dict(name=name,argv=cmd,exit=p.returncode))+'\n')
    return p
def save(name,ok,**values):
    results.append(dict(name=name,passed=bool(ok),**values))
    (out/'summary.json').write_text(json.dumps(results,indent=2)+'\n')
    print(results[-1],flush=True)
root=out/'application'
shutil.copytree(wd/'examples/clean',root)
shutil.copyfile(wd/'package-lock.json',root/'package-lock.json')
original=out/'clean.json'
p=run('verify','verify',root,'--clock','2026-12-13T00:00:00.000Z','--json',original,'--sarif',out/'clean.sarif')
receipt=json.loads(original.read_bytes())
if p.returncode or not receipt['authoritative']: raise RuntimeError('Invalid control')
for key,field,substitute in [('candidate','revision',None),('candidate','revision','c'*40),('toolchain','node','v20.20.1'),('toolchain','packageManager','npm 10.8.1')]:
    control=substitute is None
    name='positive' if control else field
    doc=json.loads(original.read_bytes())
    if not control:
        if doc[key][field]==substitute: raise RuntimeError('Control unchanged')
        doc[key][field]=substitute
    path=out/(name+'.json')
    path.write_text(json.dumps(doc,ensure_ascii=False,indent=2)+'\n')
    if control and path.read_bytes()!=original.read_bytes(): raise RuntimeError('read fixture lost canonical encoding')
    p=run(name,'read',path)
    result=json.loads(p.stdout or p.stderr)
    save(name,p.returncode==(0 if control else 3) and (control or result['kind']=='ToolFailure'),exit=p.returncode,recorded=result.get('recordedAuthoritative'),kind=result['kind'],old=receipt[key][field],new=doc[key][field])
file=root/'dist'/'excluded.ts'
file.parent.mkdir()
shutil.copyfile(root/'src/domain/order.ts',file)
before=file.read_bytes()
(out/'excluded.before').write_bytes(before)
p=run('excluded','verify',root,'--clock','2026-12-13T00:00:00.000Z','--json',file,'--sarif',out/'excluded.sarif')
after=file.read_bytes()
(out/'excluded.after').write_bytes(after)
sha=lambda x:hashlib.sha256(x).hexdigest()
observed=[] if after==before else [s for s in json.loads(after)['identity']['sources'] if s['path']=='dist/excluded.ts']
save('excluded',p.returncode==3 and after==before,exit=p.returncode,before=sha(before),after=sha(after),observed=observed)
sys.exit(0 if all(i['passed'] for i in results) else 1)
