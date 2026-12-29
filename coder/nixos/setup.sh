#!/bin/sh
# Turns a Coder workspace made from the aws-nixos template into a Genie machine that
# can run Android apps. It is safe to run twice. It may restart the machine once.
set -eu
PATH=/run/wrappers/bin:/run/current-system/sw/bin:$PATH
case $(uname -m) in
  aarch64) flake=coder-workspace-ec2-aarch64 ;;
  x86_64) flake=coder-workspace-ec2-x86_64 ;;
  *) echo "Genie does not know this processor: $(uname -m)"; exit 1 ;;
esac
[ -d ~/genie ] || git clone https://github.com/PharaohRon/genie.git ~/genie
cd ~/genie

if ! grep -q genie.nix /etc/nixos/configuration.nix; then
  sudo cp coder/nixos/genie.nix coder/nixos/dma-heap.nix /etc/nixos/
  sudo sed -i '0,/^{$/s//{\n  imports = [ .\/genie.nix ];/' /etc/nixos/configuration.nix
  # Nix ignores new files in a Git folder until Git knows them.
  sudo git -C /etc/nixos add genie.nix dma-heap.nix
fi
echo 'Setting up Docker and the kernel. This takes a few minutes.'
sudo nixos-rebuild switch --flake "/etc/nixos#$flake"

echo 'Building Genie.'
DOCKER_GID=$(stat -c %g /var/run/docker.sock)
export DOCKER_GID
sudo -E docker compose up -d --build

if [ -e /dev/dma_heap/system ]; then
  echo 'Genie is ready on port 4600.'
else
  echo 'Restarting to load the new kernel. Genie starts by itself, on port 4600, in about two minutes.'
  sudo systemctl reboot
fi
