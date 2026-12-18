# Rendered by render-config.sh. Adapted from the Pangolin installer's template,
# with the security-headers middleware from its CrowdSec variant applied.
http:
  middlewares:
    badger:
      plugin:
        badger:
          disableForwardAuth: true
    redirect-to-https:
      redirectScheme:
        scheme: https
    security-headers:
      headers:
        customResponseHeaders:
          Server: ""
          X-Powered-By: ""
        contentTypeNosniff: true
        customFrameOptionsValue: "SAMEORIGIN"
        referrerPolicy: "strict-origin-when-cross-origin"
        forceSTSHeader: true
        stsIncludeSubdomains: true
        stsSeconds: 63072000
        stsPreload: true

  routers:
    main-app-router-redirect:
      rule: "Host(`__DASHBOARD_DOMAIN__`)"
      service: next-service
      entryPoints:
        - web
      middlewares:
        - redirect-to-https
        - badger

    next-router:
      rule: "Host(`__DASHBOARD_DOMAIN__`) && !PathPrefix(`/api/v1`)"
      service: next-service
      entryPoints:
        - websecure
      middlewares:
        - security-headers
        - badger
      tls:
        certResolver: letsencrypt

    api-router:
      rule: "Host(`__DASHBOARD_DOMAIN__`) && PathPrefix(`/api/v1`)"
      service: api-service
      entryPoints:
        - websecure
      middlewares:
        - security-headers
        - badger
      tls:
        certResolver: letsencrypt

    ws-router:
      rule: "Host(`__DASHBOARD_DOMAIN__`)"
      service: api-service
      entryPoints:
        - websecure
      middlewares:
        - security-headers
        - badger
      tls:
        certResolver: letsencrypt

  services:
    next-service:
      loadBalancer:
        servers:
          - url: "http://pangolin:3002"
    api-service:
      loadBalancer:
        servers:
          - url: "http://pangolin:3000"

tcp:
  serversTransports:
    pp-transport-v1:
      proxyProtocol:
        version: 1
    pp-transport-v2:
      proxyProtocol:
        version: 2
