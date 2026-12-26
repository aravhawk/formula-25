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
async function install(source,storage={},fetch){
  const scope='https://localhost/',events={},files=[];
  let version,work;
  const self={registration:{scope},skipWaiting(){},addEventListener:(name,fn)=>{events[name]=fn;}};
  const caches={async open(key){
    version=key;
    return {...storage,addAll(requests){for(const req of requests)files.push(new URL(req.url).pathname);}};
  }};
  class Request{
    constructor(path,options){this.url=new URL(path,scope);assert.equal(options.cache,'reload');}
  }
  runInNewContext(source,{self,caches,URL,Request,fetch,location:new URL(scope)});
  events.install({waitUntil:job=>{work=job;}});
  await work;
  assert(version?.startsWith('formula25-'));
  function request(path,mode='no-cors'){
    let response;
    const request={url:new URL(path,scope).href,method:'GET',mode};
    events.fetch({request,respondWith:promise=>{response=promise;}});
    return response;
  }
  return {version,files,request};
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
test('WebGL and garage images can share a cached flag even when the server varies by Origin',async()=>{
  const image=flag(18),installed=new Response('installed'),live=new Response('live');
  const writes=[];
  let online=true;
  const {request}=await install(generate('Garage',[]),{
    put(req){writes.push(req.url);},
    // The install request and <img> omit Origin, while a texture can include it.
    match(req,options){
      const url=new URL(req.url);
      if(url.pathname!==image||url.search&&!options?.ignoreSearch)return;
      if(req.mode==='cors'&&!options?.ignoreVary)return;
      return installed;
    },
  },async()=>{if(online)return live;throw Error('offline');});
  assert.equal(await request(image,'cors'),live);
  assert.deepEqual(writes,[]);
  online=false;
  assert.equal(await request(image),installed);
  assert.equal(await request(image+'?texture','cors'),installed);
  assert.equal(request('https://other.example'+image),undefined);
});
test('An interrupted update keeps the offline garage paired with its installed bundle',async()=>{
  let online=true,garage=new Response('assets/old.js');
  const {request}=await install(generate('assets/old.js',['assets/old.js']),{
    put(req,response){if(new URL(req.url).pathname==='/')garage=response;},
    match(req){return new URL(req.url).pathname==='/'?garage:undefined;},
  },async()=>{if(online)return new Response('assets/new.js');throw Error('offline');});
  assert.equal(await (await request('/','navigate')).text(),'assets/new.js');
  online=false;
  assert.equal(await (await request('/','navigate')).text(),'assets/old.js');
});
test('The worker respects Vary for requests outside the build manifest',async()=>{
  const {request}=await install(generate('Garage',[]),{
    match(req,options){if(options?.ignoreVary)return new Response('a different variant');},
  },async()=>{throw Error('offline');});
  await assert.rejects(request('/outside-manifest','cors'),/offline/);
});
