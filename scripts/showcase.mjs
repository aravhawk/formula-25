import {chromium} from 'playwright';
import {build,preview} from 'vite';
import {mkdir,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';

const out=process.env.F25_OUT||'/tmp/f25-verify';
await mkdir(out,{recursive:true});
const session=(await readdir('dist/assets')).find(f=>/^session-.*\.js$/.test(f));
assert(session,'Run pnpm build before capturing');
// Drive the production session with the same fixed-step driver as the race tests.
// The controller runs in the automation context and is never shipped in dist.
const [driver]=await build({configFile:false,logLevel:'silent',build:{write:false,
  lib:{entry:'test/driver.js',name:'referenceDriver',formats:['iife']}}});
const server=await preview({preview:{host:'127.0.0.1',port:4196,strictPort:true}});
let browser;
try{
  browser=await chromium.launch({args:process.env.F25_VULKAN?
    ['--enable-gpu','--ignore-gpu-blocklist','--use-gl=angle','--use-angle=vulkan','--enable-features=Vulkan','--disable-vulkan-surface']:[]});
  const quality=process.env.F25_QUALITY||'ultra';
  for(const [title,round,weather,seconds] of [['grid',11,'dry',3.35],['corner',13,'dry',27.95],['rain',11,'rain',10]]){
    if(process.argv[2]&&process.argv[2]!==title)continue;
    const [width,height]=(process.env.F25_SIZE||'1280x720').split('x').map(Number);
    const page=await browser.newPage({viewport:{width,height},hasTouch:!!process.env.F25_TOUCH});
    const errors=[];
    page.on('console',m=>{
      if(m.type()==='warning')console.warn(m.text().slice(0,300));
      if(m.type()==='error'){errors.push(m.text());console.error(m.text().slice(-1200));}
    });
    page.on('pageerror',error=>{errors.push(error.message);console.error(error);});
    await page.addInitScript(prefs=>{
      for(const [key,v] of Object.entries(prefs))localStorage.setItem('formula25.v1.'+key,JSON.stringify(v));
    },{quality,weekend:{round:Number(process.env.F25_ROUND||round),weather,tyre:weather==='rain'?'WET':'MEDIUM'},line:'off',display:'wheel'});
    await page.goto(server.resolvedUrls.local[0],{waitUntil:'networkidle'});
    await page.waitForSelector('#start:enabled');
    const capture=name=>page.screenshot({path:out+'/'+name+'.jpg',quality:94});
    if(title==='grid')await capture('menu');
    await page.addScriptTag({content:driver.output[0].code});
    await page.evaluate(async url=>{
      const {Session}=await import(url);
      Session.prototype.resume=function(){window.raceSession=this;};
    },'/assets/'+session);
    await page.click('#start');
    await page.waitForFunction(()=>window.raceSession&&document.querySelector('#loading').hidden);
    await page.waitForFunction(()=>window.raceSession.audio.unit&&window.raceSession.audio.ctx.state==='running');
    const stats=await page.evaluate(async time=>{
      const s=window.raceSession,g=s.game,w=s.world,d=g.player;
      if(w.backend!=='WebGL 2')throw Error(w.backend);
      const gl=w.renderer.getContext(),gpu=gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL);
      const meter=s.audio.ctx.createAnalyser();
      s.audio.unit.connect(meter);
      function tick(){
        g.tick(1/120,g.state==='grid'?{throttle:1}:window.referenceDriver.control(g));
      }
      for(let i=0;i<Math.round(time*120)-48;i++)tick();
      // Present the last 400 ms through the real HUD, interpolator and mixer.
      s.before={distance:d.distance,offset:d.offset,heading:d.heading+d.bodyYaw};
      s.inputs=()=>g.state==='grid'?{throttle:1}:window.referenceDriver.control(g);
      s.paused=false;
      const start=performance.now();
      for(let i=0;i<=24;i++){
        s.frame(start+i*1000/60);cancelAnimationFrame(s.frameId);
        await new Promise(requestAnimationFrame);
      }
      const block=new Float32Array(meter.fftSize);meter.getFloatTimeDomainData(block);
      const peak=block.reduce((m,sample)=>Math.max(m,Math.abs(sample)),0);
      s.audio.unit.disconnect(meter);
      if(!(peak>0&&peak<=1))throw Error('Invalid V6 signal '+peak);
      return {gpu,peak,backend:w.backend,speed:Math.round(d.speed*3.6),distance:d.distance,lights:g.lights,water:g.water,pixels:w.pixels};
    },Number(process.env.F25_TIME||seconds));
    console.log(title,stats);
    if(title==='grid')assert.equal(stats.lights,5);
    else assert(stats.speed>100);
    assert.equal(stats.water>0,weather==='rain');
    await capture(title);
    if(process.env.F25_BENCH){
      console.log('Frame pacing',await page.evaluate(async()=>{
        const s=window.raceSession,w=s.world;
        s.previous=0;s.paused=false;s.frame(performance.now());
        const frames=async n=>{
          const start=w.frames,t=performance.now();
          while(w.frames<start+n){
            if(s.paused||s.world!==w||performance.now()-t>60000)throw Error('Frame capture stalled');
            await new Promise(requestAnimationFrame);
          }
          return 1000*n/(performance.now()-t);
        };
        await frames(60);
        const fps=await frames(240);
        cancelAnimationFrame(s.frameId);
        return {fps,pixels:w.pixels,p95:w.pacer.p95*1000};
      }));
    }
    await page.close();
    assert.deepEqual(errors,[]);
  }
}finally{
  await browser?.close();
  await server.close();
}
