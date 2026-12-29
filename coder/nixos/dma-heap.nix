# Builds /dev/dma_heap/system as a module, from the source of the running kernel.
{ stdenv, kernel }:
stdenv.mkDerivation {
  pname = "dma-heap";
  inherit (kernel) version src;
  nativeBuildInputs = kernel.moduleBuildDependencies;
  hardeningDisable = [ "pic" "format" ];
  unpackPhase = ''
    tar xf $src --strip-components=1 --wildcards '*/drivers/dma-buf/dma-heap.c' '*/drivers/dma-buf/heaps/system_heap.c'
    mkdir m
    cp drivers/dma-buf/dma-heap.c drivers/dma-buf/heaps/system_heap.c m/
    cd m
    sed -i '1i #include <linux/module.h>' dma-heap.c system_heap.c
    # The kernel starts these two one after the other. A module has one start function.
    sed -i 's/^subsys_initcall(dma_heap_init);//; s/^static int dma_heap_init(void)/int dma_heap_init(void)/' dma-heap.c
    sed -i 's/^module_init(system_heap_create);/int dma_heap_init(void);\nstatic int __init heap_start(void) { int r = dma_heap_init(); return r ? r : system_heap_create(); }\nmodule_init(heap_start);/' system_heap.c
    printf 'MODULE_LICENSE("GPL");\nMODULE_IMPORT_NS("DMA_BUF");\nMODULE_DESCRIPTION("DMA-BUF system heap");\n' >> system_heap.c
    printf 'obj-m := dma_heap_system.o\ndma_heap_system-y := dma-heap.o system_heap.o\n' > Makefile
  '';
  buildPhase = ''
    make -C ${kernel.dev}/lib/modules/${kernel.modDirVersion}/build M=$PWD modules
  '';
  installPhase = ''
    install -D dma_heap_system.ko $out/lib/modules/${kernel.modDirVersion}/extra/dma_heap_system.ko
  '';
}
