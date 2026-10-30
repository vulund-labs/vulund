import {spawn} from 'node:child_process';
import {mkdir} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const children=new Set();
function start(cmd,args,options={}) {const p=spawn(cmd,args,{cwd:root,stdio:'inherit',...options});children.add(p);p.once('exit',()=>children.delete(p));return p;}
async function run(cmd,args,options={}) {const p=start(cmd,args,options);await new Promise((resolve,reject)=>{p.once('error',reject);p.once('exit',(code,signal)=>code===0?resolve():reject(Error(`${cmd} failed (${signal||code})`)));});}
function stop(){for(const p of children)p.kill('SIGTERM');}
process.once('SIGINT',stop);process.once('SIGTERM',stop);
const [action,...flags]=process.argv.slice(2);
try {
  if(action==='check'&&flags.every(f=>f==='--fast')) {
    await run('go',['test','./...']);
    await run('npm',['run','check','--workspace','@vulund/web']);
    if(!flags.includes('--fast')) {await run(process.execPath,['scripts/dev.mjs','build']);await run('npm',['run','test:e2e']);}
  } else if(action==='build'&&!flags.length) {
    await mkdir(new URL('../.local/bin/',import.meta.url),{recursive:true});
    await run('go',['build','-trimpath','-o','.local/bin/vulund-api','./apps/api/cmd/api']);
    await run('npm',['run','build','--workspace','@vulund/web']);
  } else if(action==='dev'&&!flags.length) {
    await mkdir(new URL('../.local/bin/',import.meta.url),{recursive:true});
    await run('go',['build','-trimpath','-o','.local/bin/vulund-api','./apps/api/cmd/api']);
    const api=start(new URL('../.local/bin/vulund-api',import.meta.url).pathname,[]);
    const web=start('npm',['run','dev','--workspace','@vulund/web','--','--host','127.0.0.1','--port','5177','--strictPort']);
    for(const p of [api,web])p.once('exit',()=>stop());
    await Promise.all([api,web].map(p=>new Promise((resolve,reject)=>{p.once('error',reject);p.once('exit',code=>code&&code!==0?reject(Error(`Development server exited ${code}`)):resolve());})));
  } else throw Error('Usage: ./dev check [--fast] | build | dev');
} catch(error){stop();console.error(error.message);process.exitCode=1;}
