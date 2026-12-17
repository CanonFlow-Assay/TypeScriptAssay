"""Check pre-remediation lock diagnostics and unequal checkout roots containing punctuation."""
from pathlib import Path
import sys, json, shutil, subprocess, hashlib
wd=Path.cwd()
out=Path(sys.argv[1]).resolve()
out.mkdir()
old=Path(sys.argv[2]).resolve()
cli=wd/'dist/src/cli.js'
def run(tag,tool,target,mode):
    j=out/(tag+'.json')
    s=out/(tag+'.sarif')
    cmd=['node',str(tool),mode,str(target),'--clock','2026-12-13T00:00:00.000Z','--json',str(j),'--sarif',str(s)]
    p=subprocess.run(cmd,capture_output=True,timeout=45)
    for stream in ['stdout','stderr']:
        (out/(tag+'.'+stream)).write_bytes(getattr(p,stream))
    with (out/'commands.jsonl').open('a') as fh:
        fh.write(json.dumps(dict(name=tag,argv=cmd,exit=p.returncode,cliSha256=hashlib.sha256(tool.read_bytes()).hexdigest()))+'\n')
    data=j.read_bytes() if j.exists() else b''
    sarif=s.read_bytes() if s.exists() else b''
    verdict=json.loads(data).get('verdict') if data else None
    print(tag,p.returncode,verdict,'artifact sizes',len(data),len(sarif),flush=True)
    return data,sarif
run('pre-fix-bad-lock',old,out.parent/'followups/bad-lock/application','verify')
ok=True
for kind in ['sibling','ancestor']:
    results=[]
    for label,prefix in [('a','test'),('b',"Ravi's files/enterprise")]:
        root=out/prefix/kind/'application'
        shutil.copytree(wd/'examples/clean',root)
        shutil.copyfile(wd/'package-lock.json',root/'package-lock.json')
        config=root/'tsconfig.json'
        if kind=='sibling':
            config.write_text(json.dumps({**json.loads(config.read_bytes()),'references':[{'path':'../missing'}]}))
        else:
            config.unlink()
            (root.parent/'tsconfig.json').write_text('{"include":["nothing/**/*.ts"]}\n')
        data=run(kind+'-'+label,cli,root,'scan')
        results.append(data)
        print('checkout leaks', [str(root.parent).encode() in v for v in data])
        ok &= all(v and str(root.parent).encode() not in v for v in data)
    print(kind,'JSON and SARIF equal',results[0]==results[1])
    ok &= results[0]==results[1]
sys.exit(0 if ok else 1)
