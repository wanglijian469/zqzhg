#!/usr/bin/env python3
"""Site-specific, static-only guide update; no service restart or database writes.

stage ARCHIVE SHA256 -> promote -> verify; rollback restores the previous
index, manifest and checksum file. New content-addressed assets are retained.
Production base must still be v1.12.6-d977ba4. Never use for a server upgrade.
"""
from pathlib import Path
import hashlib,json,os,sys,tarfile,time,fcntl

RELEASE=Path('/opt/zqzt/releases/v1.12.6-d977ba4')
STATE=Path('/opt/zqzt/shared/guide-20261120')
def sha(p):
    h=hashlib.sha256()
    with p.open('rb') as f:
        for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    return h.hexdigest()
def put(p,b,mode=0o644):
    t=p.with_name(p.name+'.guide-next');t.write_bytes(b);t.chmod(mode);os.replace(str(t),str(p))
def inventory():return {p.relative_to(RELEASE/'map-demo').as_posix():sha(p) for p in (RELEASE/'map-demo').rglob('*') if p.is_file()}
def check(s):
    assert Path('/opt/zqzt/current').resolve()==RELEASE
    assert inventory()==s['maps'] and len(s['maps'])==77,'map_changed'
    assert sha(RELEASE/'server/exhibition')==s['binary'],'binary_changed'
    assert sha(RELEASE/'web/dist/downloads/dalunongji.apk')==s['apk'],'apk_changed'
    assert sha(Path('/etc/zqzt/exhibition.env'))==s['environment'],'environment_changed'
def save(s):put(STATE/'state.json',(json.dumps(s,indent=2)+'\n').encode(),0o600)

def main():
    action=sys.argv[1];STATE.mkdir(mode=0o700,exist_ok=True)
    with (STATE/'lock').open('w') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        if action=='stage':
            assert not (STATE/'state.json').exists(),'already_staged'
            archive=Path(sys.argv[2]);assert sha(archive)==sys.argv[3]
            assert Path('/opt/zqzt/current').resolve()==RELEASE
            with tarfile.open(str(archive)) as t:
                m=json.load(t.extractfile('guide/patch.json'))
                assert len(m['files'])<100 and len(m['maps'])==77 and len(m['commit'])==40
                s={'release':str(RELEASE),'maps':m['maps'],'binary':sha(RELEASE/'server/exhibition'),'apk':sha(RELEASE/'web/dist/downloads/dalunongji.apk'),'environment':sha(Path('/etc/zqzt/exhibition.env')),'commit':m['commit'],'files':m['files'],'status':'staged','created':int(time.time())}
                check(s);stage=STATE/'files';stage.mkdir()
                total=0
                for entry in t:
                    if entry.name=='guide/patch.json':continue
                    assert entry.isfile() and entry.name.startswith('guide/files/') and '..' not in Path(entry.name).parts
                    rel=entry.name[len('guide/files/'):]
                    assert rel in m['files'] and (rel=='index.html' or rel.startswith('assets/') and len(Path(rel).parts)==2 and Path(rel).suffix in ['.js','.css','.gz'])
                    b=t.extractfile(entry).read();total+=len(b);assert total<30000000
                    assert hashlib.sha256(b).hexdigest()==m['files'][rel]
                    p=stage/rel;p.parent.mkdir(exist_ok=True);put(p,b)
                assert {p.relative_to(stage).as_posix():sha(p) for p in stage.rglob('*') if p.is_file()}==m['files']
            s['backup']={}
            for rel in ['web/dist/index.html','manifest.json','SHA256SUMS']:
                p=RELEASE/rel;name=rel.replace('/','__');put(STATE/name,p.read_bytes(),0o600);s['backup'][rel]=sha(p)
            save(s)
        else:
            s=json.loads((STATE/'state.json').read_text());check(s)
            if action=='promote':
                assert s['status']=='staged'
                qa=json.loads((STATE/'guide-acceptance.json').read_text())
                assert qa['passed'] and {r['width'] for r in qa['layouts']}=={1440,768,390,360}
                assert sha(RELEASE/'web/dist/index.html')==s['backup']['web/dist/index.html']
                for rel,digest in s['files'].items():
                    if rel=='index.html':continue
                    target=RELEASE/'web/dist'/rel
                    if target.exists():assert sha(target)==digest,'asset_hash_collision'
                    else:put(target,(STATE/'files'/rel).read_bytes())
                # Commit the SPA entry only after every referenced chunk exists.
                put(RELEASE/'web/dist/index.html',(STATE/'files/index.html').read_bytes())
                manifest=json.loads((RELEASE/'manifest.json').read_text());manifest['guideUpdate']={'date':'2026-11-20','sourceCommit':s['commit'],'staticOnly':True}
                put(RELEASE/'manifest.json',(json.dumps(manifest,indent=2)+'\n').encode())
                checks={}
                for line in (STATE/'SHA256SUMS').read_text().splitlines():
                    digest,rel=line.split('  ',1);checks[rel]=digest
                for rel in s['files']:checks['web/dist/'+rel]=sha(RELEASE/'web/dist'/rel)
                checks['manifest.json']=sha(RELEASE/'manifest.json')
                put(RELEASE/'SHA256SUMS',''.join(v+'  '+k+'\n' for k,v in sorted(checks.items())).encode())
                s['status']='deployed';save(s)
            elif action=='rollback':
                assert s['status']=='deployed'
                for rel in ['web/dist/index.html','manifest.json','SHA256SUMS']:put(RELEASE/rel,(STATE/rel.replace('/','__')).read_bytes())
                s['status']='rolled_back';save(s)
            elif action!='verify':raise ValueError('unknown_action')
            check(s)
            expected=s['files']['index.html'] if s['status']=='deployed' else s['backup']['web/dist/index.html']
            assert sha(RELEASE/'web/dist/index.html')==expected
        print(json.dumps({'status':s['status'],'commit':s['commit'],'staticAssets':len(s['files']),'mapSnapshotsUnchanged':77,'binaryUnchanged':True,'apkUnchanged':True,'environmentUnchanged':True,'databaseWrites':False,'serviceRestart':False}))
if __name__=='__main__':main()
