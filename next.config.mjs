export default {
 output:'export',
 assetPrefix:'.',
 images:{unoptimized:true},
 experimental:{cpus:2},
 env:{NEXT_PUBLIC_HINDSIGHT_FORGE:process.env.HINDSIGHT_FORGE==='1'?'1':'0'},
};
