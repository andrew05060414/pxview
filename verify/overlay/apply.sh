#!/bin/bash
# apply.sh <app checkout> <ca.pem>: turn a checkout into a test build. The app's own code is untouched.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
app=$1
ca=$2
cp "$here/verifyRunner.js" "$app/verifyRunner.js"
printf "import './verifyRunner';\n" >> "$app/index.js"

# Android release builds trust system authorities only. Same rule as the real build otherwise: no http.
res=$app/android/app/src/main/res
mkdir -p "$res/raw" "$res/xml"
cp "$ca" "$res/raw/verify_ca.pem"
cat > "$res/xml/verify_network.xml" <<'EOF'
<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors>
      <certificates src="system" />
      <certificates src="@raw/verify_ca" />
    </trust-anchors>
  </base-config>
</network-security-config>
EOF
manifest=$app/android/app/src/main/AndroidManifest.xml
perl -0pi -e 's/android:usesCleartextTraffic="\$\{usesCleartextTraffic\}"/android:networkSecurityConfig="\@xml\/verify_network"/' "$manifest"
grep -q verify_network "$manifest"
git -C "$app" status --short
