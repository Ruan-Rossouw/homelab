# Rendered by render-config.sh into /DATA/AppData/pangolin/config/config.yml.
# The server secret is not here: it comes from SERVER_SECRET in .env.
# Options: https://docs.pangolin.net/

gerbil:
  start_port: 51820
  base_endpoint: "__DASHBOARD_DOMAIN__"

app:
  dashboard_url: "https://__DASHBOARD_DOMAIN__"
  log_level: "info"
  telemetry:
    anonymous_usage: false

domains:
  domain1:
    base_domain: "__BASE_DOMAIN__"

server:
  # Written by the geoipupdate container. Gives analytics a country per request
  # and makes country rules available.
  maxmind_db_path: "./config/GeoLite2/GeoLite2-Country.mmdb"
  cors:
    origins: ["https://__DASHBOARD_DOMAIN__"]
    methods: ["GET", "POST", "PUT", "DELETE", "PATCH"]
    allowed_headers: ["X-CSRF-Token", "Content-Type"]
    credentials: false

flags:
  require_email_verification: false
  # Nobody can register without an invite from an existing user.
  disable_signup_without_invite: true
  disable_user_create_org: false
  # Raw TCP/UDP resources would publish arbitrary ports on the VPS. Not needed.
  allow_raw_resources: false
  # The Integration API lets an API key manage resources (created in the
  # dashboard, scoped, revocable). It listens on port 3003 inside the Docker
  # network only. It is NOT published and has no Traefik route: reach it from
  # the VPS itself, over Tailscale SSH.
  enable_integration_api: true
