import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {setupCircuit,STEP} from '../src/racing.ts';
import {TimeTrial,ghostTime,ghostPose,personalBest} from '../src/time-trial.ts';
import {captureGame,restoreGame} from '../src/checkpoint.ts';
import {control} from './driver.js';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const event=json('calendar')[0],track=setupCircuit(new Circuit(json('01')),event);
test('A clean personal ghost is weather-specific, replayable by time and comparable by distance',t=>{
  const local=new Map(),prev=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{setItem:(k,v)=>local.set(k,v),getItem:k=>local.get(k)}});
  t.after(()=>{if(prev)Object.defineProperty(globalThis,'localStorage',prev);else delete globalThis.localStorage;});
  const lap=new TimeTrial(track,event);
  assert.equal(lap.ghost,null);
  for(let i=0;i<15000&&lap.state!=='finished';i++)lap.tick(STEP,control(lap));
  assert.equal(lap.state,'finished');assert.equal(lap.invalid,'');
  assert.equal(lap.saveBest(),'saved');assert.equal(lap.saveBest(),'kept');
  const record=personalBest(event,'dry');
  const chase=new TimeTrial(track,event);
  assert.equal(personalBest(event,'rain'),null);assert.deepEqual(chase.ghost,record);
  assert(Math.abs(chase.bestSectors.reduce((a,b)=>a+b)-record.time)<1e-8);
  for(let i=0;i<15000&&chase.state!=='finished';i++)chase.tick(STEP,control(chase));
  assert(chase.sectorDelta.every(s=>Number.isFinite(s)&&Math.abs(s)<.002));
  assert.equal(record.time,lap.player.lapTimes[0]);
  assert.equal(ghostPose(record,record.time+.1,track.length),null);
  for(const station of [0,34.5,605.2,track.length-1,track.length]){
    const time=ghostTime(record,station,track.length),pose=ghostPose(record,time,track.length);
    assert(Math.abs(pose.distance-station)<.08);assert(Number.isFinite(pose.bodyYaw));
  }
  // A damaged new recording must not overwrite a complete ghost.
  lap.trace.length-=3;
  assert.equal(lap.saveBest(),'failed');assert.deepEqual(personalBest(event,'dry'),record);
  local.set(local.keys().next().value,JSON.stringify({...record,trace:[0,0,0]}));
  assert.equal(personalBest(event,'dry'),null);
});
test('A time trial checkpoint retains split samples without copying the personal best',()=>{
  const trial=new TimeTrial(track,event);
  for(let i=0;i<350;i++)trial.tick(STEP,control(trial));
  const saved=structuredClone(captureGame(trial));
  assert(!('ghost' in saved.race));assert(saved.race.trace.length>50);
  const resumed=new TimeTrial(track,event);restoreGame(resumed,saved);
  for(const g of [trial,resumed])for(let i=0;i<100;i++)g.tick(STEP,control(g));
  assert.deepEqual(trial.trace,resumed.trace);
});
test('Corrupt time gates cannot resume into a clean trial',()=>{
  const trial=new TimeTrial(track,event);
  for(let i=0;i<125;i++)trial.tick(STEP,control(trial));
  for(const mutate of [a=>a.pop(),a=>a[3]=0,a=>a[1]=1e6,a=>a[a.length-3]=1e6]){
    const saved=structuredClone(captureGame(trial));mutate(saved.race.trace);
    assert.throws(()=>restoreGame(new TimeTrial(track,event),saved),/time trial recording/);
  }
});
test('Cutting a corner or touching a barrier invalidates a trial',()=>{
  for(const reason of ['track','wall']){
    const trial=new TimeTrial(track,event);
    if(reason==='track')trial.player.offset=track.width+1;
    else trial.player.contacts=1;
    trial.tick(STEP);
    assert(trial.invalid);trial.player.lapTimes.push(70);trial.state='finished';
    assert.equal(trial.saveBest(),null);
  }
});
