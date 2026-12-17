from pathlib import Path
import json,subprocess,hashlib,shutil,os,sys,copy
candidate=Path.cwd()
cli=candidate/'dist/src/cli.js'
out=Path(sys.argv[1]).resolve()
out.mkdir()
ref=Path(sys.argv[2]).resolve()
clock='2026-12-13T00:00:00.000Z'
results=[]
def write(path,value):
 path.parent.mkdir(parents=True,exist_ok=True)
 path.write_text(value if isinstance(value,str) else json.dumps(value,indent=2)+'\n')
def load(path):return json.loads(path.read_bytes())
def save(name,ok,**detail):
 results.append(dict(name=name,passed=bool(ok),**detail))
 print(json.dumps(results[-1]),flush=True)
 write(out/'summary.json',results)
def run(name,*args,tool=cli):
 argv=['node',str(tool),*map(str,args)]
 r=subprocess.run(argv,capture_output=True,timeout=45)
 for stream in ['stdout','stderr']:(out/(name+'.'+stream)).write_bytes(getattr(r,stream))
 write(out/(name+'.exit'),str(r.returncode)+'\n')
 with (out/'commands.jsonl').open('a') as file:file.write(json.dumps(dict(name=name,argv=argv,actual=r.returncode))+'\n')
 return r
def project(name):
 root=out/name/'application'
 shutil.copytree(candidate/'examples/clean',root)
 shutil.copyfile(candidate/'package-lock.json',root/'package-lock.json')
 return root
def amend(file,**kw):write(file,{**load(file),**kw})
def verify(name,root,*args,tool=cli,dest=None,mode='verify'):
 path=dest or out/(name+'.json')
 result=run(name,mode,root,'--clock',clock,'--json',path,'--sarif',out/(name+'.sarif'),*args,tool=tool)
 doc=load(path) if path.exists() else {}
 return result.returncode,doc
def read(name,path,expected):
 r=run(name,'read',path)
 obj=json.loads(r.stdout or r.stderr)
 save(name,r.returncode==expected and (expected!=3 or (r.stdout==b'' and obj['kind']=='ToolFailure')),exit=r.returncode,expected=expected,recorded=obj.get('recordedAuthoritative'),kind=obj['kind'])
def nonpass(name,code,doc):
 save(name,code in (1,2,3) and not doc.get('authoritative'),exit=code,verdict=doc.get('verdict',{}).get('kind'),authoritative=doc.get('authoritative'),fresh=doc.get('decisionInputs',{}).get('inputsFresh'),complete=(doc.get('identity') or {}).get('complete'))
root=project('positive')
code,r=verify('clean',root)
assert code==0 and r['authoritative'] and r['identity']['complete']
read('clean-read',out/'clean.json',0)
for label in ['roles','commands','inconsistent-commands','altered-source']:
 item=copy.deepcopy(r)
 if label=='roles':
  scope=item['scope']
  assert scope['domainPaths'] and scope['boundaryPaths']
  scope['domainPaths'],scope['boundaryPaths']=scope['boundaryPaths'],scope['domainPaths']
 elif label=='commands':
  item['requiredCommands'][0]['command']='node -e "process.exit(77)"'
  item['decisionInputs']['expectedCommands'][0]=item['requiredCommands'][0]['command']
 elif label=='inconsistent-commands':
  item['requiredCommands'][0]['command']='node -e "process.exit(77)"'
 else:item['identity']['sources'][0]['digest']='f'*64
 assert item['artifacts']==r['artifacts'] and item['identity']['digest']==r['identity']['digest']
 path=out/(label+'.json')
 write(path,item)
 read(label+'-read',path,3)
code,historic=verify('wp1-default',root,tool=ref)
assert code==0 and historic['schemaVersion']=='ts-assay-receipt/0.2'
read('real-v02',out/'wp1-default.json',0)
code,v1=verify('wp1-v01',root,'--compat','v0.1',tool=ref)
assert code==0 and v1['schemaVersion']=='ts-assay-receipt/0.1'
read('real-v01',out/'wp1-v01.json',0)
code,compat=verify('wp2-v01',root,'--compat','v0.1')
assert code==0
for label,path in [('source',['candidate','sourceContentDigest']),('policy',['policy','digest']),('compiler',['projectConfig','effectiveCompilerOptionsDigest'])]:
 a,b,c=v1,compat,r
 for key in path:a,b,c=a[key],b[key],c[key]
 save('v01-'+label,a==b,wp1=a,wp2=b,v03=c)
root=project('workspace')
write(root.parent/'package.json',{'private':True,'workspaces':['application']})
(root/'package-lock.json').rename(root.parent/'package-lock.json')
write(root/'package.json',{'name':'application','version':'1.0.0','private':True})
code,doc=verify('workspace-member',root)
nonpass('workspace-member',code,doc)
root=project('workspace-control')
write(root/'package.json',{'private':True,'workspaces':['packages/*']})
code,doc=verify('workspace-root',root)
nonpass('workspace-root',code,doc)
root=project('config-shadow')
(root/'tsconfig.json').rename(root.parent/'tsconfig.json')
amend(root.parent/'tsconfig.json',include=['application/src/**/*.ts'])
amend(root/'.tsassay.json',requiredCommands=['node -e "require(\'node:fs\').writeFileSync(\'tsconfig.json\',JSON.stringify({extends:\'./missing-config.json\'}))"'])
code,doc=verify('nearer-config',root)
nonpass('nearer-config',code,doc)
code,doc=verify('nearer-config-rescan',root,mode='scan')
nonpass('nearer-config-rescan',code,doc)
for variant in ['duplicate','valid']:
 root=project('direct-'+variant)
 shared=root.parent/'shared'
 write(shared/'src/value.ts','export const value = 3;\n')
 duplicate='"composite":false,' if variant=='duplicate' else ''
 write(shared/'tsconfig.json','{"compilerOptions":{'+duplicate+'"composite":true},"include":["src/**/*.ts"]}\n')
 amend(root/'tsconfig.json',references=[{'path':'../shared'}])
 code,doc=verify('direct-'+variant,root)
 if variant=='duplicate':nonpass('duplicate-member-direct-reference',code,doc)
 else:save('valid-reference',code==0,exit=code)
root=project('source-symlink')
write(root.parent/'shared/value.ts','export const nested = 1;\n')
(root/'src/linked').symlink_to('../..'+'/shared',target_is_directory=True)
amend(root/'.tsassay.json',domainGlobs=['src/domain/**/*.ts','src/linked/**/*.ts'])
code,doc=verify('directory-link',root)
nonpass('directory-link',code,doc)
for kind in ['npm-shrinkwrap.json','../package-lock.json']:
 name='alias-'+Path(kind).stem
 root=project(name)
 dest=root/kind
 (root/'package-lock.json').rename(dest)
 original=dest.read_bytes()
 (out/(name+'-before.json')).write_bytes(original)
 code,doc=verify(name,root,dest=dest)
 save(name,code==3 and dest.read_bytes()==original,exit=code,changed=dest.read_bytes()!=original,recorded=doc.get('authoritative'))
print('passed',sum(c['passed'] for c in results),'of',len(results))
sys.exit(0 if all(c['passed'] for c in results) else 1)
