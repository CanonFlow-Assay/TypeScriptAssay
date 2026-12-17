"""Focused WP2 follow-ups. Run from a built checkout with a fresh external directory."""
from pathlib import Path
import sys,json,shutil,hashlib,subprocess
wd=Path.cwd()
out=Path(sys.argv[1]).resolve()
out.mkdir()
cli=wd/'dist/src/cli.js'
clock='2026-12-13T00:00:00.000Z'
summary=[]
def project(name):
    root=out/name/'application'
    shutil.copytree(wd/'examples/clean',root)
    shutil.copyfile(wd/'package-lock.json',root/'package-lock.json')
    return root
def write(file,data):
    file.parent.mkdir(parents=True,exist_ok=True)
    file.write_text(data if isinstance(data,str) else json.dumps(data,indent=2)+'\n')
def amend(file,**changes):
    write(file,{**json.loads(file.read_bytes()),**changes})
def sha(raw):
    return hashlib.sha256(raw).hexdigest()
def observe(name,target,dest=None,sarif=None,mode='verify'):
    j=dest or out/(name+'.json')
    s=sarif or out/(name+'.sarif')
    cmd=['node',str(cli),mode,str(target),'--clock',clock,'--json',str(j),'--sarif',str(s)]
    p=subprocess.run(cmd,timeout=45,capture_output=True)
    with (out/'commands.jsonl').open('a') as f:
        f.write(json.dumps({'name':name,'argv':cmd,'exit':p.returncode})+'\n')
    for stream in ['stdout','stderr']:
        (out/(name+'.'+stream)).write_bytes(getattr(p,stream))
    doc=json.loads(j.read_bytes()) if j.exists() and j.read_bytes().startswith(b'{') else {}
    if j.exists(): (out/(name+'.result')).write_bytes(j.read_bytes())
    if s.exists(): (out/(name+'.report')).write_bytes(s.read_bytes())
    return {'exit':p.returncode,'verdict':doc.get('verdict',{}).get('kind'),'authoritative':doc.get('authoritative'),'fresh':doc.get('decisionInputs',{}).get('inputsFresh')},doc
def check(name,ok,r,**more):
    summary.append(dict(name=name,passed=bool(ok),**r,**more))
    print(json.dumps(summary[-1]),flush=True)
    write(out/'summary.json',summary)
for name,path,fmt,content in [
    ('parent-manifest','../package.json','json','{"name":"local-parent","private":true}\n'),
    ('parent-workspace','../package.json','sarif','{"private":true,"workspaces":["application"]}\n'),
    ('pnpm-workspace','pnpm-workspace.yaml','json',"packages:\n  - 'modules/*'\n"),
    ('lock-control','../package-lock.json','sarif','{"name":"local-parent","lockfileVersion":3}\n')]:
    root=project(name)
    file=(root/path).resolve()
    if name=='lock-control': (root/'package-lock.json').unlink()
    write(file,content)
    original=file.read_bytes()
    (out/(name+'.before')).write_bytes(original)
    r,doc=observe(name,root,dest=file if fmt=='json' else None,sarif=file if fmt=='sarif' else None)
    after=file.read_bytes()
    (out/(name+'.after')).write_bytes(after)
    workspace=((doc.get('identity') or {}).get('project') or {}).get('workspace',{})
    check(name,r['exit']==3 and after==original,r,changed=after!=original,before=sha(original),after=sha(after),workspace=workspace)
name='nearer-policy'
root=project(name)
amend(root/'.tsassay.json',requiredCommands=['node -e "require(\'node:fs\').writeFileSync(\'src/.tsassay.json\',\'{}\')"'])
target=root/'src'
r,doc=observe(name,target)
later,laterdoc=observe(name+'-rescan',target,mode='scan')
check(name,r['exit']!=0 and not r['authoritative'] and r['fresh']!=True,r,rescan=later)
for name,pattern in [('brace-link','src/{domain,linked}/**/*.ts'),('plain-link','src/linked/**/*.ts')]:
    root=project(name)
    write(root.parent/'shared/value.ts','export const nested = 1;\n')
    (root/'src/linked').symlink_to('../../shared',target_is_directory=True)
    amend(root/'.tsassay.json',domainGlobs=['src/domain/**/*.ts',pattern])
    r,doc=observe(name,root)
    sources=(doc.get('identity') or {}).get('sources',[])
    linked=[(s['path'],s['disposition']) for s in sources if 'linked' in s['path']]
    check(name,r['exit']!=0 and not r['authoritative'] and all(k!='analyzed' for p,k in linked),r,linked=linked)
name='bad-lock'
root=project(name)
write(root/'package-lock.json','{"name":"one","name":"two"}')
r,doc=observe(name,root)
check(name,r['exit']==3 and r['verdict']=='ToolFailure' and (out/(name+'.sarif')).exists(),r)
print('passed',sum(item['passed'] for item in summary),'of',len(summary))
sys.exit(0 if all(item['passed'] for item in summary) else 1)
