# Stock Caddy plus the Cloudflare DNS module, which gets the public certificate
# for the split-DNS names (see README.md).
FROM caddy:2.11.9-builder AS build
RUN xcaddy build --with github.com/caddy-dns/cloudflare@v0.2.4

FROM caddy:2.11.9
COPY --from=build /usr/bin/caddy /usr/bin/caddy
