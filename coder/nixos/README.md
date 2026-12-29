# Android apps on a NixOS workspace

This sets up the live sandbox, Android apps included, on a virtual machine from Coder's `aws-nixos` template.

1. Create a workspace from `aws-nixos`. Choose an ARM instance with 8 vCPUs, such as `m7g.2xlarge`.
2. Open its terminal and run:

   ```sh
   git clone https://github.com/PharaohRon/genie.git ~/genie
   sh ~/genie/coder/nixos/setup.sh
   ```

3. The machine restarts once. After about two minutes, open port 4600 from the workspace's port list.

**Stopping the workspace can erase it.** We saw the template replace the machine on the next start. If that happens, run the two commands again.

## What it changes

- [genie.nix](genie.nix) turns on Docker and the network modules the phone uses.
- [dma-heap.nix](dma-heap.nix) builds the DMA-BUF heap that Android's video encoder needs. The standard NixOS kernel leaves it out. It comes from the kernel's own source.

Tested on `m7g.2xlarge` with kernel 6.18.
