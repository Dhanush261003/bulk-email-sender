import {build} from 'esbuild';
await build({entryPoints:['src/vendor-entry.mjs'],outfile:'dist/vendor.mjs',bundle:true,minify:true,format:'esm',platform:'browser',target:['es2022'],legalComments:'eof'});
console.log('Built Microsoft sign-in and HTML sanitization dependencies. Static app is ready in dist/.');
