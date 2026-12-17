"""Exercise equivalent policy selections with a shared task or a literal group directory.
From a built TypeScriptAssay checkout, give a fresh output directory outside all projects.
"""
from pathlib import Path
import hashlib
import json
import shutil
import subprocess
import sys

def write(path, value):
    path.write_text(json.dumps(value, indent=2)+'\n')

def invoke(wd, out, label, args):
    argv = ['node', str(wd/'dist/src/cli.js'), *map(str,args)]
    run = subprocess.run(argv, capture_output=True, timeout=45)
    write(out/(label+'.command.json'), dict(argv=argv,exit=run.returncode))
    (out/(label+'.stdout')).write_bytes(run.stdout)
    (out/(label+'.stderr')).write_bytes(run.stderr)
    return run

def exercise(wd, out, family, prefix, pairs):
    parent = out/family
    root = parent/'app'
    shutil.copytree(wd/'examples/clean', root)
    shutil.copyfile(wd/'package-lock.json', root/'package-lock.json')
    src = root/'src/domain/order.ts'
    shutil.copyfile(src,root/'index.ts')
    shared = parent/'shared'
    shared.mkdir()
    shutil.copyfile(src,shared/'order.ts')
    link = root/prefix/'linked'
    link.parent.mkdir(parents=True,exist_ok=True)
    link.symlink_to('../'*len(link.parent.relative_to(root).parts)+'../shared',target_is_directory=True)
    if not (link/'order.ts').samefile(shared/'order.ts'):
        return [dict(name=family,passed=False,fixture='unresolved link')]
    conf = root/'tsconfig.json'
    write(conf,{**json.loads(conf.read_bytes()),'include':['src/**/*.ts','index.ts']})
    policy = root/'.tsassay.json'
    base = json.loads(policy.read_bytes())
    rows = []
    for kind,patterns in pairs:
        if family == 'literal':
            patterns = [p.replace('(web)', r'\(web\)') for p in patterns]
        name = family+'-'+kind
        updated = {**base, 'domainGlobs':base['domainGlobs']+patterns}
        write(policy,updated)
        write(out/(name+'.policy.json'),updated)
        dest = out/(name+'.json')
        sarif = out/(name+'.sarif')
        p = invoke(wd,out,name,['verify',root,'--clock','2026-12-13T00:00:00.000Z','--json',dest,'--sarif',sarif])
        read = invoke(wd,out,name+'.read',['read',dest])
        receipt = json.loads(dest.read_bytes())
        inventory = {s['path']:s['disposition'] for s in receipt['identity']['sources']}
        readback = json.loads(read.stdout)
        linked = link.relative_to(root).as_posix()
        ok = (p.returncode==read.returncode==2 and receipt['verdict']['kind']=='Inconclusive'
              and not receipt['authoritative'] and not readback['recordedAuthoritative']
              and not receipt['identity']['complete'] and inventory.get(linked)=='symlink'
              and not any(path.startswith(linked+'/') for path in inventory)
              and inventory.get('index.ts')=='analyzed'
              and inventory.get('src/domain/order.ts')=='analyzed'
              and receipt['artifacts']['sarifDigest']==hashlib.sha256(sarif.read_bytes()).hexdigest())
        rows.append(dict(name=name,passed=ok,patterns=patterns,exit=p.returncode,verdict=receipt['verdict']['kind'],
                         recorded=readback['recordedAuthoritative'],complete=receipt['identity']['complete'],sources=inventory))
    return rows

def main():
    wd = Path.cwd()
    out = Path(sys.argv[1]).resolve()
    out.mkdir()
    rows = exercise(wd,out,'mixed','src',[
        ('separate',['index.ts','src/linked/order.ts']),
        ('combined',['{index.ts,src/linked/order.ts}']),
        ('wild-separate',['*.ts','src/linked/**/*.ts']),
        ('wild-combined',['{*.ts,src/linked/**/*.ts}'])])
    for label,prefix in [('ordinary','src/web'),('literal','src/(web)')]:
        rows.extend(exercise(wd,out,label,prefix,[
            ('static',['index.ts',prefix+'/linked/order.ts']),
            ('wild',['index.ts',prefix+'/linked/**/*.ts'])]))
    write(out/'summary.json',rows)
    return 0 if all(r['passed'] for r in rows) else 1

if __name__=='__main__':
    sys.exit(main())
