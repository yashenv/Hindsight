const fs=require('node:fs');
const {execFileSync}=require('node:child_process');
execFileSync('cargo',['build','--locked','--manifest-path','engine/Cargo.toml','--release','--target','wasm32-unknown-unknown'],{stdio:'inherit'});
const bytes=fs.readFileSync('engine/target/wasm32-unknown-unknown/release/memory_box_engine.wasm');
fs.writeFileSync('src/engine-bytes.cjs', 'module.exports='+JSON.stringify(bytes.toString('base64'))+';\n');
