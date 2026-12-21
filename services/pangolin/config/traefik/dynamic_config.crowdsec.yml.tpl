# Rendered by render-config.sh --crowdsec. The base template plus the CrowdSec
# middleware. The bouncer key is filled in from CROWDSEC_BOUNCER_KEY.
http:
  middlewares:
    badger:
      plugin:
        badger:
          disableForwardAuth: true
    redirect-to-https:
      redirectScheme:
        scheme: https
    crowdsec:
      plugin:
        crowdsec:
          enabled: true
          logLevel: INFO
          updateIntervalSeconds: 15
          updateMaxFailure: 0
          defaultDecisionSeconds: 15
          httpTimeoutSeconds: 10
          crowdsecMode: live
          crowdsecAppsecEnabled: true
          crowdsecAppsecHost: crowdsec:7422
          crowdsecAppsecFailureBlock: true
          crowdsecAppsecUnreachableBlock: true
          crowdsecAppsecBodyLimit: 10485760
          crowdsecLapiKey: "__CROWDSEC_BOUNCER_KEY__"
          crowdsecLapiHost: crowdsec:8080
          crowdsecLapiScheme: http
          # Nothing sits in front of Traefik, so a client's own
          # X-Forwarded-For header must never be believed: trust no proxy.
          # (The installer's template trusts 0.0.0.0/0 here.)
          forwardedHeadersTrustedIPs: []
          clientTrustedIPs:
            - "127.0.0.1/32"
    security-headers-all:
      # Applied to every site at the entrypoint (the per-router security-headers
      # below stays for the dashboard). Drops the Server header so the apps'
      # names and versions are not advertised.
      headers:
        customResponseHeaders:
          Server: ""
          X-Powered-By: ""
        contentTypeNosniff: true
        referrerPolicy: "strict-origin-when-cross-origin"
        forceSTSHeader: true
        stsIncludeSubdomains: true
        stsSeconds: 63072000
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

tls:
  options:
    default:
      minVersion: VersionTLS12
      # Only authenticated-encryption suites for TLS 1.2 (the CBC ones are
      # dropped). TLS 1.3's suites are fixed and all strong.
      cipherSuites:
        - TLS_ECDHE_ECDSA_WITH_AES_256_GCM_SHA384
        - TLS_ECDHE_RSA_WITH_AES_256_GCM_SHA384
        - TLS_ECDHE_ECDSA_WITH_CHACHA20_POLY1305_SHA256
        - TLS_ECDHE_RSA_WITH_CHACHA20_POLY1305_SHA256
        - TLS_ECDHE_ECDSA_WITH_AES_128_GCM_SHA256
        - TLS_ECDHE_RSA_WITH_AES_128_GCM_SHA256
      # Refuse a handshake for a name we have no certificate for, instead of
      # serving the default certificate to anyone who asks.
      sniStrict: true

tcp:
  serversTransports:
    pp-transport-v1:
      proxyProtocol:
        version: 1
    pp-transport-v2:
      proxyProtocol:
        version: 2
