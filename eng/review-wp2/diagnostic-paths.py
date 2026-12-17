"""Check that changing only a checkout directory name preserves failure diagnostics."""
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import sys

def run(wd, out, group, name, prefix):
    root = out/prefix/group/'application'
    shutil.copytree(wd/'examples/clean',root)
    shutil.copyfile(wd/'package-lock.json',root/'package-lock.json')
    config = root/'tsconfig.json'
    if group=='sibling':
        config.write_text(json.dumps({**json.loads(config.read_bytes()),'references':[{'path':'../missing'}]}))
    else:
        config.unlink()
        (root.parent/'tsconfig.json').write_text('{"include":["nothing/**/*.ts"]}\n')
    stem = group+'-'+name
    j = out/(stem+'.json')
    s = out/(stem+'.sarif')
    cmd=['node',str(wd/'dist/src/cli.js'),'scan',str(root),'--clock','2026-12-13T00:00:00.000Z','--json',str(j),'--sarif',str(s)]
    p=subprocess.run(cmd,capture_output=True,timeout=45)
    (out/(stem+'.stdout')).write_bytes(p.stdout)
    (out/(stem+'.stderr')).write_bytes(p.stderr)
    (out/(stem+'.command.json')).write_text(json.dumps(dict(argv=cmd,exit=p.returncode),indent=2)+'\n')
    doc=json.loads(j.read_bytes())
    if p.returncode!=3 or doc['verdict']['kind']!='ToolFailure' or doc['artifacts']['sarifDigest']!=hashlib.sha256(s.read_bytes()).hexdigest():
        raise ValueError('Missing expected failure receipt or SARIF')
    return j.read_bytes(),s.read_bytes(),doc['verdict']['error']

def main():
    wd=Path.cwd()
    out=Path(sys.argv[1]).resolve()
    out.mkdir()
    results=[]
    for group in ['sibling','ancestor']:
        baseline=run(wd,out,group,'baseline','base/enterprise')
        for name,prefix in [('plain','Buyers and Sellers/enterprise'),('punctuation',"Buyers' and Sellers' Portal/enterprise")]:
            doc,sarif,message=run(wd,out,group,name,prefix)
            row=dict(case=group+'-'+name,jsonEqual=doc==baseline[0],sarifEqual=sarif==baseline[1],
                     leakedIn=[k for k,data in [('JSON',doc),('SARIF',sarif)] if prefix.encode() in data],
                     expected=baseline[2],actual=message)
            results.append(row)
            print(json.dumps(row),flush=True)
    (out/'summary.json').write_text(json.dumps(results,indent=2)+'\n')
    return 0 if all(x['jsonEqual'] and x['sarifEqual'] and not x['leakedIn'] for x in results) else 1
if __name__=='__main__':
    sys.exit(main())
