"""Update only the public app and the existing Expo Go iOS deployment."""
import json
import re
import subprocess
import tarfile
from pathlib import Path
import requests
from expo_go import mobile, archive, PRIVATE, SSH, origin, verify

dist = mobile / "dist"
bundle = re.search(r'src="/(_expo/[^"]+\.js)"', (dist / "index.html").read_text())[1]
package = PRIVATE / "app-sync.tar.gz"
with tarfile.open(archive) as ios, tarfile.open(package, "w:gz") as out:
    url = json.load(ios.extractfile("manifest"))["launchAsset"]["url"].split("/ios.js")[0]
    live = requests.get(url, headers={"expo-platform":"ios"}, timeout=20)
    if live.status_code != 200 or live.json()["extra"]["expoClient"]["extra"]["stationKey"] != json.loads((PRIVATE/"expo-go-keys.json").read_text())[1]:
        raise RuntimeError("Expo Go configuration mismatch")
    for name in ["ios.js","Feather.ttf","icon.png","smog.png","clear.png","manifest"]:
        out.addfile(ios.getmember(name), ios.extractfile(name))
    out.add(dist, arcname="dist")

cmd = """set -eu
web=/opt/nhiptho/current/mobile/dist
go=/opt/nhiptho/expo-go
test -f "$web/index.html"
test -f "$go/manifest"
tmp=$(mktemp -d /opt/nhiptho/app-sync.XXXXXXXX)
cd "$tmp"
tar xzf -
mkdir backup
cp -a "$web" "$go" backup/
install -m 644 *.png *.ttf ios.js "$go/"
install -m 644 manifest "$go/manifest.next"
mv "$go/manifest.next" "$go/manifest"
mv dist/index.html index.html
cp -R dist/. "$web/"
install -m 644 index.html "$web/index.html.next"
mv "$web/index.html.next" "$web/index.html"
echo "Backup: $tmp/backup"
"""
print("Nhap mat khau SSH VPS (ky tu se an).", flush=True)
with package.open("rb") as stream:
    subprocess.run(SSH+[cmd],stdin=stream,check=True)
assert requests.get(origin+"/",timeout=20).content == (dist/"index.html").read_bytes()
assert requests.get(origin+"/"+bundle,timeout=30).content == (dist/bundle).read_bytes()
verify()
print("Web + Expo Go OK")
