import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {join, relative} from 'node:path';

// Run only the generic checker body against synthetic filesystem functions.
const source=readFileSync(new URL('./prepare-pages.mjs',import.meta.url),'utf8');
const body=source.replace(/^import [^\n]+;\n/gm,'');
const check=new Function('assert','createHash','lstatSync','readFileSync','readdirSync','writeFileSync','join','relative','process','console',body);
const html='<html><title>カイセン</title><script src="./assets/entry.js"></script><link href="./assets/style.css"></html>';
const original={
 'dist/index.html':Buffer.from(html),
 'dist/assets/entry.js':Buffer.from('const fixture=1;'),
 'dist/assets/style.css':Buffer.from('body{}'),
 'dist/third-party-notices.txt':Buffer.from('anonymous notice')
};
function fixture(mode='normal'){
 const reads=new Map(),writes=[];
 const state=Object.fromEntries(Object.entries(original).map(([k,v])=>[k,Buffer.from(v)]));
 function read(p,enc){
  const count=(reads.get(p)||0)+1;reads.set(p,count);
  if(mode==='html-changed'&&p==='dist/index.html'&&count===2)state[p]=Buffer.from(html.replace('カイセン','変化済'));
  if(mode==='js-changed'&&p==='dist/assets/entry.js'&&count===2)state[p]=Buffer.from('const fixture=2;');
  if(mode==='utf8-late'&&p==='dist/assets/entry.js')state[p]=Buffer.concat([Buffer.from('// anonymous invalid byte '),Buffer.from([count===1?0x80:0x81])]);
  if(mode==='late-hook'&&p==='dist/assets/entry.js'&&count===2)state[p]=Buffer.from('/*__kaisenReadState*/');
  if(mode==='invalid-html'&&p==='dist/index.html')state[p]=Buffer.from('<html>wrong</html>');
  if(mode==='initial-hook'&&p==='dist/assets/entry.js')state[p]=Buffer.from('/*__kaisenReadState*/');
  if(mode==='late-fault'&&p==='dist/assets/entry.js'&&count===2)throw Error('anonymous late read fault');
  if(!state[p])throw Error('anonymous missing '+p);
  const data=Buffer.from(state[p]);
  return enc?data.toString(enc):data;
 }
 function ls(p){if(p==='dist')return ['index.html','third-party-notices.txt','assets'];if(p==='dist/assets')return ['entry.js','style.css'];throw Error(p);}
 function stat(p){return {isSymbolicLink:()=>false,isDirectory:()=>p==='dist/assets',isFile:()=>p!=='dist/assets'};}
 function run(){return check(assert,createHash,stat,read,ls,(p,data)=>writes.push([p,data]),join,relative,{env:{BUILD_COMMIT:'1'.repeat(40)}},{log(){}});}
 return {reads,writes,run,state};
}
test('existing normal receipt and independent reads',()=>{
 const f=fixture();f.run();assert.equal(f.writes.length,1);
 const [path,data]=f.writes[0];assert.equal(path,'dist/deployment.json');
 const receipt=JSON.parse(data);assert.equal(receipt.commit,'1'.repeat(40));
 assert.deepEqual(receipt.files,Object.fromEntries(Object.entries(original).map(([p,v])=>[p.slice(5),createHash('sha256').update(v).digest('hex')])));
 assert.equal(f.reads.get('dist/index.html'),2);assert.equal(f.reads.get('dist/assets/entry.js'),2);
});
for(const [name,mode] of [['HTML changed after check','html-changed'],['JS same-length change after check','js-changed'],['JS late development marker','late-hook']]){
 test(name,()=>{const f=fixture(mode);assert.throws(()=>f.run(),/Validated public file changed before receipt/);assert.equal(f.writes.length,0);});
}
for(const [name,mode,error] of [['invalid HTML old guard','invalid-html',/Expected Kaisen entry point/],['initial JS hook old guard','initial-hook',/Development observation hook/],['late read error old guard','late-fault',/anonymous late read fault/]]){
 test(name,()=>{const f=fixture(mode);assert.throws(()=>f.run(),error);assert.equal(f.writes.length,0);});
}
test('different raw malformed UTF-8 bytes with identical decoded text are rejected',()=>{
 assert.equal(Buffer.from([0x80]).toString('utf8'),Buffer.from([0x81]).toString('utf8'));
 const f=fixture('utf8-late');assert.throws(()=>f.run(),/Validated public file changed before receipt/);assert.equal(f.writes.length,0);
});
