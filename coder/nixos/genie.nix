# What a NixOS machine needs to run Genie with Android apps.
{ config, ... }:
{
  virtualisation.docker.enable = true;
  boot.extraModulePackages = [ (config.boot.kernelPackages.callPackage ./dma-heap.nix { }) ];
  boot.kernelModules = [
    "dma_heap_system"
    "ip_tables"
    "iptable_nat"
    "iptable_filter"
    "ipt_REJECT"
    "xt_REDIRECT"
    "xt_conntrack"
    "xt_multiport"
    "xt_owner"
  ];
}
