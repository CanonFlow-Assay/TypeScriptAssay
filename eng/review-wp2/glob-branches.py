"""Compare four equivalent source policies, including a regular file beside a directory link.
Run from the built candidate root with a fresh path outside any project.
"""
import hashlib
import json
import shutil
import subprocess
import sys
from pathlib import Path

def emit(path, value):
    path.write_text(json.dumps(value, indent=2) + '\n')

def verify(wd, out, name, root, globs):
    policy = json.loads((wd/'examples/clean/.tsassay.json').read_bytes())
    policy['domainGlobs'] += globs
    emit(root/'.tsassay.json', policy)
    emit(out/(name+'.policy.json'), policy)
    dest = out/(name+'.json')
    sarif = out/(name+'.sarif')
    cmd = ['node',str(wd/'dist/src/cli.js'),'verify',str(root),'--json',str(dest),'--sarif',str(sarif),'--clock','2026-12-13T00:00:00.000Z']
    p = subprocess.run(cmd,capture_output=True,timeout=45)
    (out/(name+'.stdout')).write_bytes(p.stdout)
    (out/(name+'.stderr')).write_bytes(p.stderr)
    emit(out/(name+'.command.json'),{'argv':cmd,'exit':p.returncode})
    doc = json.loads(dest.read_bytes())
    if hashlib.sha256(sarif.read_bytes()).hexdigest() != doc['artifacts']['sarifDigest']:
        raise ValueError('Unbound SARIF')
    paths = {s['path']:s['disposition'] for s in doc['identity']['sources']}
    findings = sorted([f['ruleId'],f['path'],f['fingerprint']] for f in doc['findings'])
    return {'name':name,'exit':p.returncode,'verdict':doc['verdict']['kind'],'authoritative':doc['authoritative'],
            'complete':doc['identity']['complete'],'sources':paths,'findings':findings}

def main():
    wd=Path.cwd()
    out=Path(sys.argv[1]).resolve()
    out.mkdir()
    root=out/'application'
    shutil.copytree(wd/'examples/clean',root)
    shutil.copyfile(wd/'package-lock.json',root/'package-lock.json')
    shutil.copytree(root/'src/domain',root/'src/part1')
    (out/'shared').mkdir()
    shutil.copyfile(root/'src/part1/order.ts',out/'shared/external.ts')
    (root/'src/part2').symlink_to('../../shared',target_is_directory=True)
    rows=[]
    for issue in (False,True):
        if issue:
            shutil.copyfile(wd/'tests/fixtures/rules/TSA-B02/bad/src/domain/value.ts',root/'src/part1/value.ts')
        for label,globs in [('separate',['src/part1/**/*.ts','src/part2/**/*.ts']),
                            ('list',['src/{part1,part2}/**/*.ts']),
                            ('range',['src/part{1..2}/**/*.ts']),
                            ('nested',['src/{part{1..2},other}/**/*.ts'])]:
            name=('blocked-' if issue else 'clean-')+label
            row=verify(wd,out,name,root,globs)
            sources=row['sources']
            row['passed']=(not row['authoritative'] and not row['complete']
               and (row['exit'],row['verdict'])==((1,'Fail') if issue else (2,'Inconclusive'))
               and sources.get('src/part1/order.ts')=='analyzed'
               and sources.get('src/part2')=='symlink'
               and not any(s.startswith('src/part2/') for s in sources)
               and any(f[:2]==['TSA-B02','src/part1/value.ts'] for f in row['findings'])==issue)
            rows.append(row)
            emit(out/'summary.json',rows)
            print(json.dumps(row),flush=True)
    return 0 if all(r['passed'] for r in rows) else 1

if __name__=='__main__':
    sys.exit(main())
