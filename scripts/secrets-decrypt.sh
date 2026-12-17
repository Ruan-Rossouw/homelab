#!/bin/sh
# Decrypt one service's committed ciphertext into the .env docker compose
# reads. Portable entry point for secret decryption — unlike the Makefile
# targets, this doesn't require `make`.
# Usage: scripts/secrets-decrypt.sh <service-name>
#
# Uses a path relative to the repo root, not an absolute one, so that it also
# works where `sops` is a wrapper that runs a Docker container with only $PWD
# mounted (as /work). An absolute host path like /DATA/... doesn't exist
# inside that container. The Dell ran `sops` that way on ZimaOS.
#
# If sops fails, .env is left empty. Test first: see docs/secrets.md,
# "How It Runs".
set -eu

SERVICE="${1:?Usage: scripts/secrets-decrypt.sh <service-name>}"
REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$REPO_ROOT"

sops --decrypt --input-type dotenv --output-type dotenv \
	"services/$SERVICE/secrets.enc.env" \
	> "services/$SERVICE/.env"
