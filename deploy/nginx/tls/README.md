# Nginx TLS material (never committed)

`deploy/nginx/nginx.conf:37-38` expects `server.crt` and `server.key` in this
directory. `docker-compose.yml` mounts it read-only to `/etc/nginx/tls`.

## Local development pair (self-signed, NOT for production)

A local self-signed pair is generated for development only:

| item | value |
|---|---|
| subject / issuer | `C=CN, O=KeiMai CRM Local Development, OU=Local Only, CN=localhost` |
| subjectAltName | `DNS:localhost, DNS:nginx, IP:127.0.0.1` |
| validity | 365 days |
| key | RSA 2048, `basicConstraints=CA:FALSE`, `keyUsage=digitalSignature,keyEncipherment`, `extendedKeyUsage=serverAuth` |

`nginx.conf` uses `server_name _` (catch-all server), so the certificate covers
the names this edge is actually reached by: `localhost`, the compose service
name `nginx`, and loopback `127.0.0.1`.

Regenerate the pair with:

```bash
openssl req -x509 -nodes -newkey rsa:2048 -sha256 -days 365 \
  -keyout deploy/nginx/tls/server.key -out deploy/nginx/tls/server.crt \
  -subj "/C=CN/O=KeiMai CRM Local Development/OU=Local Only/CN=localhost" \
  -addext "subjectAltName=DNS:localhost,DNS:nginx,IP:127.0.0.1" \
  -addext "basicConstraints=critical,CA:FALSE" \
  -addext "keyUsage=critical,digitalSignature,keyEncipherment" \
  -addext "extendedKeyUsage=serverAuth"
```

## Production

1. Have the internal CA issue a certificate for the deployment hostname.
2. Replace `server.crt` / `server.key` with the issued files (key mode `0600`),
   injected through the secret-management system of the deployment environment.
3. Start `nginx` only after both files exist; nginx refuses to start otherwise.

**The private key must never be committed.** The root `.gitignore` ignores
`*.key`, `*.pem`, `*.jks`, `*.keystore` and `deploy/nginx/tls/*.crt`, so neither
the local self-signed pair nor the production key/certificate is versioned.
This directory is tracked only for `.gitkeep` and this README, so the bind
mount target exists before any certificate is injected.
