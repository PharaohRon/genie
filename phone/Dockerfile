# Sits next to the phone and reads the traffic of the app under test.
FROM mitmproxy/mitmproxy:12.3.2
USER root
RUN apt-get update && apt-get install -y --no-install-recommends iptables socat unzip && rm -rf /var/lib/apt/lists/*
COPY record.py fence.sh /genie/
ENTRYPOINT []
