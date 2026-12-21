# Docker Guard

Lets the Hub (on the Mac) see and restart the **Dell's** containers, and
nothing more. It is the same gate the Hub uses locally
(`services/hub/guard/guard.js`), run on the Dell.

What it forwards to Docker: list containers, start, stop or restart a named
container, and a health ping. Everything else (create, exec, kill, delete,
copy files, images, volumes, networks, host info) is answered `403` by the
guard itself, and request bodies are never forwarded.

## Three locks

1. **A token.** Every request needs `Authorization: Bearer <GUARD_TOKEN>`.
2. **A firewall rule.** The Dell's `homelab-restrict-ports` lets only the Mac
   (`192.168.68.114`) reach port 2375, from the LAN and from nowhere else (not
   other LAN devices, not the tailnet). See
   [`docs/primary-node.md`](../../docs/primary-node.md#docker-guard-port-2375).
3. **The allowlist** above, which holds even if both of the others fail.

The port is bound to the Dell's LAN address only, never `0.0.0.0`.

## Set up on the Dell

```bash
cd /DATA/Infrastructure/homelab/services/docker-guard
(umask 077; echo "GUARD_TOKEN=$(openssl rand -hex 24)" > .env)
docker compose up -d --build
```

Then give the Mac the same token: in `services/hub/.env` on the Mac set

```text
DOCKER_HOSTS=mac=http://docker-proxy:2375,dell=http://192.168.68.110:2375
DOCKER_TOKENS=dell=<the same token>
```

and `docker compose up -d` in `services/hub`.

## Check it (only with names that do not exist)

From the Mac, with the token: list works, exec, create and delete are `403`,
and without the token everything is `401`. From any other device the port
must time out.
