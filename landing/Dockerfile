# Static landing site. Build first: `yarn workspace @biddaloy/landing build` writes landing/dist.
# TLS and the Cloudflare-only rule belong to the edge, so this container speaks plain HTTP on 80.
# Digest is the same nginx pin as deploy/compose.edge.yml.
FROM nginx:1.31-alpine@sha256:25a0ee122bb000ec1286aa01f6dd34c8e01fb1a2c730e723398c513093cdc2c8
COPY dist/ /usr/share/nginx/html/
COPY nginx.conf /etc/nginx/conf.d/default.conf
