from pathlib import Path
import json,base64,mimetypes,shutil
out=Path('dist')
shutil.rmtree(out,ignore_errors=True)
(out/'server').mkdir(parents=True)
(out/'.openai').mkdir()
assets={'/'+p.name:[mimetypes.guess_type(p.name)[0] or 'application/octet-stream',base64.b64encode(p.read_bytes()).decode()] for p in Path('public').iterdir()}
assets['/index.html'][0]='text/html; charset=utf-8'
(out/'server/index.js').write_text('const catalog='+Path('public/catalog.json').read_text()+';\nconst assets='+json.dumps(assets)+';\n'+Path('worker.mjs').read_text())
shutil.copy('.openai/hosting.json',out/'.openai/hosting.json')
