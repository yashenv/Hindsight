export default {
 output:'export',
 assetPrefix:'.',
 images:{unoptimized:true},
 experimental:{cpus:2},
 env:{NEXT_PUBLIC_MEMORY_BOX_FORGE:process.env.MEMORY_BOX_FORGE==='1'?'1':'0'},
};
