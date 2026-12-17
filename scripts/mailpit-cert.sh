#!/bin/sh
set -eu
umask 077
mkdir -p "$1"
cd "$1"
if [ -s smtp.key ] && openssl x509 -in smtp.crt -noout -checkend 604800 >/dev/null 2>&1; then
  exit 0
fi
openssl req -x509 -nodes -newkey rsa:2048 -days 365 -sha256 \
  -subj '/CN=mailpit' -addext 'subjectAltName=DNS:mailpit,DNS:localhost,IP:127.0.0.1' \
  -keyout smtp.key.new -out smtp.crt.new
mv smtp.key.new smtp.key
mv smtp.crt.new smtp.crt
