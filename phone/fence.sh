#!/bin/sh
# Runs inside the phone's network. It keeps the app off private networks, such as
# cloud metadata, and sends the app's web traffic through the recorder.
set -e
case "$1" in
  up)
    # The phone may talk to itself. That is also how traffic reaches the recorder.
    iptables -A OUTPUT -o lo -j ACCEPT
    iptables -A OUTPUT -d 127.0.0.0/8 -j ACCEPT
    iptables -A OUTPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
    for net in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 198.18.0.0/15 224.0.0.0/4 240.0.0.0/4; do
      iptables -A OUTPUT -d "$net" -j REJECT
    done
    ip6tables -P OUTPUT DROP 2>/dev/null || true
    ;;
  app)
    # Only this app is recorded. The phone's own chatter is left out.
    iptables -t nat -A OUTPUT -p tcp -m owner --uid-owner "$2" -m multiport --dports 80,443,8080,8443 -j REDIRECT --to-ports 8899
    # HTTP/3 cannot be recorded. Apps fall back to HTTPS when it is refused.
    iptables -I OUTPUT -p udp --dport 443 -m owner --uid-owner "$2" -j REJECT
    ;;
esac
