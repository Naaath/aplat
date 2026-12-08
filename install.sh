#!/bin/sh
# Install the standalone `aplat` binary and its Agent Skill (agentskills.io).
# Usage: curl -fsSL https://raw.githubusercontent.com/Naaath/aplat/main/install.sh | sh
set -eu

REPO="${APLAT_REPO:-Naaath/aplat}"
INSTALL_DIR="${APLAT_INSTALL_DIR:-$HOME/.local/bin}"

OS="$(uname -s)"
ARCH="$(uname -m)"

case "$OS" in
  Darwin) os="darwin" ;;
  Linux) os="linux" ;;
  *)
    echo "aplat: unsupported OS: $OS (macOS and Linux are supported)" >&2
    exit 1
    ;;
esac

case "$ARCH" in
  arm64 | aarch64) arch="arm64" ;;
  x86_64 | amd64) arch="x64" ;;
  *)
    echo "aplat: unsupported architecture: $ARCH (arm64 and x64 are supported)" >&2
    exit 1
    ;;
esac

ASSET="aplat-${os}-${arch}"
if [ -n "${APLAT_VERSION:-}" ]; then
  URL="https://github.com/${REPO}/releases/download/${APLAT_VERSION}/${ASSET}"
else
  URL="https://github.com/${REPO}/releases/latest/download/${ASSET}"
fi

mkdir -p "$INSTALL_DIR"
TMP="$(mktemp "${INSTALL_DIR}/.aplat.XXXXXX")"
trap 'rm -f "$TMP"' EXIT

echo "Downloading ${ASSET} from ${REPO}..."
curl -fsSL "$URL" -o "$TMP"
chmod +x "$TMP"
mv "$TMP" "${INSTALL_DIR}/aplat"
trap - EXIT

echo "Installed ${INSTALL_DIR}/aplat ($("${INSTALL_DIR}/aplat" --version))"
"${INSTALL_DIR}/aplat" install-skill >/dev/null && echo "Installed aplat skill for your agents."

case ":${PATH}:" in
  *":${INSTALL_DIR}:"*) ;;
  *)
    echo ""
    echo "Add ${INSTALL_DIR} to your PATH to run \`aplat\` from anywhere:"
    echo "  export PATH=\"${INSTALL_DIR}:\$PATH\""
    ;;
esac

echo ""
echo "Try the interactive canvas right now:"
echo "  aplat demo"
