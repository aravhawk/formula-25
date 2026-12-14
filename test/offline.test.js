import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {flag} from '../src/assets.ts';
import config from '../vite.config.ts';

// Exercise the script the build actually installs. The mock cache keeps the
// request URLs so a new circuit asset can't silently disappear offline.
function generate(source,assets){
  const bundle={'index.html':{source}};
  for(const name of assets)bundle[name]={type:'chunk'};
  let script;
  config.plugins.find(p=>p.name==='offline').generateBundle.call({emitFile:file=>{script=file;}},{},bundle);
  assert.equal(script.fileName,'sw.js');
  return script.source;
}
async function install(source){
  const scope='https://localhost/',events={},files=[];
  let version,work;
  const self={registration:{scope},skipWaiting(){},addEventListener:(name,fn)=>{events[name]=fn;}};
  const caches={async open(key){
    version=key;
    return {addAll(requests){for(const req of requests)files.push(new URL(req.url).pathname);}};
  }};
  class Request{
    constructor(path,options){this.url=new URL(path,scope);assert.equal(options.cache,'reload');}
  }
  runInNewContext(source,{self,caches,URL,Request});
  events.install({waitUntil:job=>{work=job;}});
  await work;
  assert(version?.startsWith('formula25-'));
  return {version,files};
}
test('A garage-only HTML change or a new JS chunk invalidates the offline cache',async()=>{
  const assets=['assets/session-aaa.js','assets/car-bbb.js'];
  const first=generate('Garage',assets);
  assert.equal(generate('Garage',[...assets].reverse()),first);
  const {version}=await install(first);
  assert.notEqual((await install(generate('New garage',assets))).version,version);
  assert.notEqual((await install(generate('Garage',['assets/car-ccc.js',assets[0]]))).version,version);
});
test('The offline install covers the whole grid, all circuits and every garage backdrop',async()=>{
  const {files}=await install(generate('Garage',['assets/session-a.js','assets/game-b.css']));
  const expected=['/','/assets/session-a.js','/assets/game-b.css','/season/calendar.json',
    '/assets/handwheel.webp','/assets/driver-cell.webp','/assets/paddock.hdr'];
  for(let round=1;round<=24;round++){
    const n=String(round).padStart(2,'0');
    expected.push('/season/'+n+'.json','/season/buildings-'+n+'.json','/assets/land-'+n+'.webp',flag(round));
  }
  for(const name of ['day','dusk','forest','night','floodlit','harbour','stadium','wet','storm','clearing']){
    expected.push('/assets/paddock-'+name+'.webp');
  }
  assert.equal(new Set(files).size,files.length);
  for(const url of expected)assert(files.includes(url),url+' missing from offline cache');
});
