FROM ubuntu:24.04
ENV DEBIAN_FRONTEND=noninteractive DISPLAY=:1 NODE_PATH=/usr/lib/node_modules

RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl gnupg python3 python3-pip \
      xvfb x11vnc fluxbox xterm novnc websockify \
    && curl -fsSL https://deb.nodesource.com/setup_22.x | bash - \
    && apt-get install -y --no-install-recommends nodejs \
    && npm i -g playwright \
    && npx playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/*

COPY start.sh browse.js /opt/ghostdesk/
RUN tr -d '\015' < /opt/ghostdesk/start.sh > /tmp/s && mv /tmp/s /opt/ghostdesk/start.sh && chmod +x /opt/ghostdesk/start.sh
WORKDIR /workspace
EXPOSE 6080
CMD ["/opt/ghostdesk/start.sh"]
