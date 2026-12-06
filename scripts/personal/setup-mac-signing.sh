#!/usr/bin/env bash
# One-time Mac setup: a self-signed code-signing certificate in its own keychain, so local builds
# keep a stable identity (macOS then remembers keychain and folder permissions across updates) and
# can be signed over ssh, where the login keychain is unavailable.
set -euo pipefail

SIGN_DIR="$HOME/.t3/signing"
KEYCHAIN="$HOME/Library/Keychains/t3-personal-signing.keychain-db"
CERT_NAME="T3 Code Personal Signing"

if [[ -f "$KEYCHAIN" ]]; then
  echo "Already set up: $KEYCHAIN"
  exit 0
fi

mkdir -p "$SIGN_DIR"
chmod 700 "$SIGN_DIR"
PASSWORD_FILE="$SIGN_DIR/keychain-password"
[[ -f "$PASSWORD_FILE" ]] || (umask 077 && openssl rand -hex 24 >"$PASSWORD_FILE")
PASSWORD="$(cat "$PASSWORD_FILE")"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT
cat >"$TMP_DIR/cert.cnf" <<EOF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $CERT_NAME
[ext]
basicConstraints = critical,CA:false
keyUsage = critical,digitalSignature
extendedKeyUsage = critical,codeSigning
EOF
openssl req -x509 -newkey rsa:2048 -nodes -days 7300 -config "$TMP_DIR/cert.cnf" \
  -keyout "$TMP_DIR/key.pem" -out "$TMP_DIR/cert.pem" 2>/dev/null
openssl pkcs12 -export -inkey "$TMP_DIR/key.pem" -in "$TMP_DIR/cert.pem" \
  -name "$CERT_NAME" -passout "pass:$PASSWORD" -out "$TMP_DIR/identity.p12"

security create-keychain -p "$PASSWORD" "$KEYCHAIN"
security set-keychain-settings "$KEYCHAIN"
security unlock-keychain -p "$PASSWORD" "$KEYCHAIN"
security import "$TMP_DIR/identity.p12" -k "$KEYCHAIN" -P "$PASSWORD" -T /usr/bin/codesign
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$PASSWORD" "$KEYCHAIN" >/dev/null
echo "Created $CERT_NAME in $KEYCHAIN"
