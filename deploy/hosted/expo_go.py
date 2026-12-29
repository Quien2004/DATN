"""Publish the iOS Expo Go launch files without exposing Metro or SSH credentials."""
import io
import json
import re
import secrets
import subprocess
import sys
import tarfile
from pathlib import Path
import requests

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))
from deploy.vps import HOST, SSH, PRIVATE

mobile = ROOT / 'mobile'
archive = PRIVATE / 'expo-go.tar.gz'
origin = 'https://' + HOST
metro = 'http://127.0.0.1:8082' if '--metro-8082' in sys.argv else 'http://127.0.0.1:8081'
qr = PRIVATE / 'Expo-Go-iPhone.png'
log = PRIVATE / 'expo-go-install.log'


def prepare():
    keyfile = PRIVATE / 'expo-go-keys.json'
    if not keyfile.exists():
        keyfile.write_text(json.dumps([secrets.token_hex(24) for _ in range(2)]))
    code, key = json.loads(keyfile.read_text())
    assert all(re.fullmatch('[0-9a-f]{48}', k) for k in (code, key))
    path = '/go/' + code
    manifest = requests.get(metro+'/', headers={'expo-platform':'ios','accept':'application/expo+json'},timeout=15).json()
    username = manifest['extra']['expoGo'].get('username')
    if not username:
        raise RuntimeError('Sign in to Expo CLI with the same account as Expo Go before packaging.')
    bundle = requests.get(metro+'/index.bundle?platform=ios&dev=false&hot=false&lazy=false&minify=true&transform.engine=hermes&transform.routerRoot=app&unstable_transformProfile=hermes-stable',timeout=150)
    bundle.raise_for_status()
    js = re.sub(r'^//# source(Mapping)?URL=.*$', '',bundle.content.decode(),flags=re.M)
    assert 'X-Station-Key' in js and metro.split('//')[1] not in js
    assets = [mobile/'assets/sky/clear.png', mobile/'assets/sky/smog.png',
              mobile/'node_modules/@expo/vector-icons/build/vendor/react-native-vector-icons/Fonts/Feather.ttf']
    files = {}
    for asset in assets:
        assert 'name:"'+asset.stem+'",type:"'+asset.suffix[1:]+'"' in js
        files[asset.name] = asset.read_bytes()
    assert js.count('httpServerLocation:') == len(assets)
    location = origin + path
    js = re.sub(r'httpServerLocation:"/assets/[^"]*"', 'httpServerLocation:"'+location+'"', js)
    assert 'unstable_path=.' not in js
    files['ios.js'] = js.encode()
    files['icon.png'] = (mobile/'assets/icon.png').read_bytes()
    client = manifest['extra']['expoClient']
    client.pop('_internal',None)
    client.update(hostUri=HOST, iconUrl=location+'/icon.png', extra={'stationKey':key})
    manifest['extra']['expoGo'] = dict(username=username,debuggerHost=HOST,developer={'tool':'expo-cli'},packagerOpts={'dev':False},mainModuleName='index')
    manifest['launchAsset']['url'] = location+'/ios.js?v='+manifest['id']
    files['manifest'] = json.dumps(manifest,ensure_ascii=False).encode()
    for secret in ['reader','nhiptho-password.txt']:
        if (PRIVATE/secret).exists():
            assert (PRIVATE/secret).read_bytes().strip() not in files['ios.js']+files['manifest']
    config = ''
    for name in files:
        is_manifest = name == 'manifest'
        url = path if is_manifest else path+'/'+name
        headers = ('default_type application/expo+json; add_header expo-protocol-version 0; add_header expo-sfv-version 0;' if is_manifest else '')
        config += f"""
location = {url} {{
    auth_basic off;
    access_log off;
    alias /opt/nhiptho/expo-go/{name};
    {headers}
    add_header Cache-Control "private, no-store";
}}
"""
    for endpoint in ['/station/node01','/station/node01/dust']:
        config += f"""
location = /go-api{endpoint} {{
    auth_basic off;
    if ($http_x_station_key != "{key}") {{ return 403; }}
    limit_except GET {{ deny all; }}
    limit_req zone=station_limit burst=15 nodelay;
    proxy_pass_request_headers off;
    proxy_pass http://127.0.0.1:18761{endpoint};
    add_header Cache-Control "private, no-store";
}}
"""
    files['go.inc'] = config.encode()
    if '--with-history' in sys.argv:
        with tarfile.open(PRIVATE/'nhiptho-deploy.tar.gz') as deployed:
            prior = deployed.extractfile('deploy/hosted/api.py').read().decode().replace('\r\n','\n')
        source = Path(__file__).with_name('api.py').read_text(encoding='utf8')
        helper = source[source.index('def day_history('):source.index('def create_app(')]
        handler = source[source.index('        if not dust and "day"'):source.index('        saved=cache.get(dust)')]
        helper = (ROOT/'deploy/chart_history.py').read_text(encoding='utf8') + '\n\n' + helper
        updated = prior
        for marker, addition in [('from mobile_read import snapshot', 'import psycopg2\nfrom contextlib import closing\n'),
                                 ('def create_app(', helper), ('        saved=cache.get(dust)',handler)]:
            assert updated.count(marker)==1
            updated = updated.replace(marker,addition+marker)
        compile(updated,'history-api.py','exec')
        files['history-api.py'] = updated.encode()
        files['prior-api.py'] = (PRIVATE/'api-before-chart.py').read_bytes()
    with tarfile.open(archive,'w:gz') as tar:
        for name,data in files.items():
            entry = tarfile.TarInfo(name)
            entry.size = len(data)
            tar.addfile(entry,io.BytesIO(data))
    subprocess.run(['node','-e',"require('qrcode').toFile(process.argv[1],require('fs').readFileSync(0,'utf8'),{width:640})",str(qr)],cwd=mobile,input=('exps://'+HOST+path).encode(),check=True)
    print('Ready',manifest['runtimeVersion'], len(js), 'characters')


def install():
    cmd = r"""set -eu
exec 2>&1
umask 077
dir=$(mktemp -d /root/go.XXXXXXXX)
cd "$dir"
tar xzf -
if test -f history-api.py; then
    api=/opt/nhiptho/current/deploy/hosted/api.py
    if ! diff --strip-trailing-cr -q history-api.py "$api"; then
        diff --strip-trailing-cr -q prior-api.py "$api" || { echo "Unexpected API version"; exit 1; }
        /opt/nhiptho/venv/bin/python -m py_compile history-api.py
        cp "$api" backup.py
        install -m 644 history-api.py "$api"
        systemctl restart nhiptho-api
        for i in $(seq 1 15); do
            sleep 1
            if curl -fsS --max-time 6 "http://127.0.0.1:18761/station/node01?day=2026-12-26" -o result.json && grep -q 'chart' result.json; then
                echo "History API ready"
                break
            fi
            if test "$i" = 15; then
                install -m 644 backup.py "$api"
                systemctl restart nhiptho-api
                echo "API rolled back"
                exit 1
            fi
        done
    fi
fi
conf=/etc/nginx/conf.d/nhiptho-https.conf
cp "$conf" old.conf
base=/opt/nhiptho/expo-go
install -d -m 755 "$base"
install -m 644 *.png *.ttf ios.js manifest "$base/"
if test -f /etc/nhiptho/go.inc; then cp /etc/nhiptho/go.inc prior.inc; fi
install -m 600 go.inc /etc/nhiptho/go.inc
if ! grep -q '/etc/nhiptho/go' "$conf"; then
    sed -i '/listen 443 ssl;/a\    include /etc/nhiptho/go*.inc;' "$conf"
fi
if ! nginx -t || ! systemctl reload nginx; then
    cp old.conf "$conf"
    if test -f prior.inc; then cp prior.inc /etc/nhiptho/go.inc; else unlink /etc/nhiptho/go.inc; fi
    exit 1
fi
systemctl is-active nginx nhiptho-api nhiptho-dashboard
"""
    print('Nhap mat khau SSH cua VPS (ky tu se an).',flush=True)
    with archive.open('rb') as stream, log.open('w') as out:
        result = subprocess.run(SSH+[cmd], stdin=stream, stdout=out)
        print('EXIT',result.returncode,file=out)
    sys.exit(result.returncode)


def verify():
    code, key = json.loads((PRIVATE/'expo-go-keys.json').read_text())
    base = origin + '/go/' + code
    def get(url, status=200, **options):
        try:
            r = requests.get(url, timeout=60, allow_redirects=False, **options)
        except requests.RequestException as exc:
            raise RuntimeError(type(exc).__name__) from None
        assert r.status_code == status, (r.status_code,status)
        return r
    r = get(base, headers={'expo-platform':'ios','accept':'multipart/mixed,application/expo+json,application/json'})
    assert r.headers['expo-protocol-version']=='0'
    manifest = r.json()
    assert manifest['extra']['expoClient']['extra']['stationKey']==key
    with tarfile.open(archive) as tar:
        expected = json.load(tar.extractfile('manifest'))['extra']['expoGo'].get('username')
        assert expected and manifest['extra']['expoGo'].get('username') == expected, 'Expo Go account mismatch'
        for name in ['ios.js','Feather.ttf','icon.png','smog.png','clear.png']:
            print('Checking',name,flush=True)
            url = manifest['launchAsset']['url'] if name=='ios.js' else base+'/'+name
            assert url.startswith(base+'/')
            assert get(url).content==tar.extractfile(name).read()
    print('Expo Go iOS',manifest['runtimeVersion'],'bundle and assets OK')
    for suffix in ['', '/dust']:
        url = origin+'/go-api/station/node01'+suffix
        get(url,403)
        data = get(url,headers={'X-Station-Key':key}).json()
        print(suffix or 'station',data['latest']['time'],len(data.get('forecasts',[])))
    get(origin+'/')
    assert 'latest' in get(origin+'/station/node01').json()
    get(origin+'/dashboard/')
    assert get(origin+'/dashboard/_stcore/health').text.strip()=='ok'
    print('Public website, station and dashboard OK')


if __name__ == '__main__':
    if '--verify' in sys.argv:
        verify()
        sys.exit()
    if '--install' in sys.argv:
        install()
    else:
        prepare()
