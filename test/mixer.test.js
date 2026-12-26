import test from 'node:test';
import assert from 'node:assert/strict';
import {audio} from '../src/audio.ts';
import {mixPanel} from '../src/mixer.ts';

test('Stopping and restarting a pending sound check leaves only the latest meter and frame loop',async t=>{
  const pending=Promise.withResolvers(),frames=new Set(),meters=new Set();
  const play={},elements={mixPlay:play,mixDone:{},mixReset:{},mixMeter:{querySelectorAll:()=>[]}};
  const track={event:{city:'Test'},step:5,telemetrySpeed:[180],at:()=>({curvature:0})};
  const original={...audio};
  Object.assign(audio,{ctx:{state:'running',createChannelSplitter:()=>({disconnect(){}})},out:{},
    output:{connect:s=>meters.add(s),disconnect:s=>meters.delete(s)}});
  t.mock.method(audio,'arm',()=>pending.promise);
  t.mock.method(audio,'silence',()=>{});
  t.mock.method(audio,'update',()=>{});
  Object.assign(globalThis,{
    document:{getElementById:id=>elements[id],querySelectorAll:()=>[]},window:new EventTarget(),
    requestAnimationFrame:fn=>{frames.add(fn);return fn;},cancelAnimationFrame:fn=>frames.delete(fn)
  });
  t.after(()=>{
    for(const key of ['document','window','requestAnimationFrame','cancelAnimationFrame'])delete globalThis[key];
    delete audio.ctx;delete audio.out;delete audio.output;Object.assign(audio,original);
  });
  mixPanel({show(){},close(){},track,water:0});
  const first=play.onclick();
  await play.onclick();
  const second=play.onclick();
  pending.resolve();
  await Promise.all([first,second]);
  assert.equal(frames.size,1);
  assert.equal(meters.size,1);
  await play.onclick();
  assert.equal(frames.size,0);
  assert.equal(meters.size,0);
});
