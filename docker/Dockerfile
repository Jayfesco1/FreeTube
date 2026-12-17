# FreeTube test image: builds the app and serves its window through noVNC (http://localhost:6080/vnc.html)
FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl xz-utils xvfb x11vnc novnc websockify openbox \
      libgtk-3-0 libnss3 libxss1 libasound2t64 libgbm1 libxtst6 libxkbcommon0 libdrm2 \
      libatk-bridge2.0-0 libcups2 fonts-noto-color-emoji fonts-dejavu \
    && rm -rf /var/lib/apt/lists/*

RUN curl -fsSL https://nodejs.org/dist/v22.12.0/node-v22.12.0-linux-x64.tar.xz | tar -xJ -C /usr/local --strip-components=1 \
    && npm install -g pnpm@10.28.0

WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm run pack \
    && (cd node_modules/electron && node install.js)

COPY docker/entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh && useradd -m -u 1001 ft && mkdir -p /home/ft/.config /tmp/.X11-unix \
    && chown -R ft /app /home/ft && chmod 1777 /tmp/.X11-unix
USER ft
WORKDIR /app
ENV HOME=/home/ft ELECTRON_DISABLE_SANDBOX=1
EXPOSE 6080
VOLUME /home/ft/.config
ENTRYPOINT ["/entrypoint.sh"]
