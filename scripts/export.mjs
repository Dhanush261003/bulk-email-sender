import {readFile,mkdir} from 'node:fs/promises';
import {spawnSync} from 'node:child_process';
// Explicit file selection keeps Site identity, Git history, node_modules and local data out of the export.
const files=['dist','src','scripts','api','server','package.json','package-lock.json','vercel.json','README.md','DEPLOYMENT.md','core.test.mjs','providers.test.mjs','template.test.mjs','ui.test.mjs','workspace.test.mjs','backend.test.mjs','editor.test.mjs','.gitignore','.env.example'];
const {default:process}=await import('node:process');
const destination=process.argv[2]||'/workspace/letterly-vercel.zip';
const python='import zipfile,os,sys\nwith zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_DEFLATED) as z:\n for entry in sys.argv[2:]:\n  if os.path.isdir(entry):\n   for root,dirs,names in os.walk(entry):\n    for name in names:\n     p=os.path.join(root,name);z.write(p,p)\n  else:z.write(entry,entry)';
const result=spawnSync('python',['-c',python,destination,...files],{stdio:'inherit'});
if(result.status!==0)process.exit(result.status||1);
console.log('Exported '+destination);
