#!/bin/bash
# certs.sh <folder>: throwaway authorities and server certificates, never committed.
set -eu
mkdir -p "$1"
cd "$1"
for name in ca stranger; do
  openssl req -x509 -newkey rsa:2048 -nodes -keyout $name.key -out $name.pem -days 30 \
    -subj "/CN=pxview verify $name" -addext basicConstraints=critical,CA:TRUE \
    -addext keyUsage=critical,keyCertSign,cRLSign
  openssl req -newkey rsa:2048 -nodes -keyout $name-server.key -out $name-server.csr -subj /CN=localhost
  printf 'subjectAltName=DNS:localhost,IP:10.0.2.2,IP:127.0.0.1\nextendedKeyUsage=serverAuth\nbasicConstraints=CA:FALSE\n' > ext
  openssl x509 -req -in $name-server.csr -CA $name.pem -CAkey $name.key -CAcreateserial -days 30 \
    -extfile ext -out $name-server.pem
done
rm ca.key stranger.key ext ./*.csr
