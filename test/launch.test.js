import {present} from "./replay.js";
import {comparison,status} from "../src/ui/telemetry.ts";
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/sim/circuit.ts';
import {GrandPrix,STEP,setupCircuit} from '../src/sim/racing.ts';
import {captureGame,restoreGame} from '../src/sim/checkpoint.ts';
import {resumeStart,startPrompt} from '../src/sim/launch.ts';
import {assistsFor,choosePreset,drivingSettings,presetName,presets} from '../src/sim/driving.ts';
import {setupFor} from '../src/sim/setup.ts';

const json=name=>JSON.parse(readFileSync(new URL('../src/tracks/'+name+'.json',import.meta.url)));
const event=json('calendar')[0],track=setupCircuit(new Circuit(json('01')),event);
const race=(opts={})=>new GrandPrix(track,event,3,'race',0,{manualStart:true,...opts});
const hold={throttle:.68,clutch:true};
const run=(g,n,cmd=hold)=>{for(let i=0;i<n;i++)g.tick(STEP,cmd);};
function launch(pedal,ramp,options={}){
  const g=race(options),d=g.player;
  g.ai=[];g.players=[d];g.order=[d];d.assists=assistsFor(g.launch?presets.Simulation:presets.Sport);
  for(let i=0;i<1000&&g.state==='grid';i++)g.tick(STEP,{throttle:pedal,clutch:true});
  let spin=0;
  for(let i=0;i<1200&&d.speed<100/3.6;i++){
    const throttle=ramp?Math.min(1,.6+.4*(g.raceTime/2.4)**2):1;
    g.tick(STEP,{throttle});spin+=d.wheelspin*STEP;
  }
  assert(d.speed>=100/3.6);assert.equal(d.penalties,0);
  return {time:g.raceTime,spin};
}

test('A manual grid waits for the clutch and the field leaves when all five lights go out',()=>{
  const g=race(),d=g.player,car=g.ai[0],slot=d.distance;
  run(g,900,{});assert.equal(g.lights,0);assert.equal(g.state,'grid');
  assert(!d.toggleReverse());assert(!d.shift(1));
  assert.match(startPrompt(g,'Space'),/Hold Space/);
  run(g,380,{throttle:1,digital:true,clutch:true});
  assert.equal(g.lights,5);assert(Math.abs(d.engineRPM-9612)<2);
  assert.equal(status(present(g)),'CLUTCH');
  assert.match(startPrompt(g,'Space'),/Release at lights out/);
  for(let i=0;i<500&&g.state!=='race';i++)g.tick(STEP,hold);
  assert.equal(g.lights,0);assert.equal(g.state,'race');
  const from=car.distance;run(g,55);assert(car.distance>from);assert.equal(d.distance,slot);
  assert.match(startPrompt(g,'Space'),/Release Space/);
  run(g,3,{throttle:1});assert(!d.clutchHeld);assert(d.distance>slot);
  assert(Math.abs(g.launch.reaction-56*STEP)<1e-6);
  assert.match(g.message,/Reaction/);assert.equal(d.penalties,0);
});

test('A lift before the first light cancels staging. A release under power after it costs five seconds once',()=>{
  const g=race(),d=g.player;
  run(g,28);run(g,28,{throttle:1});assert.equal(g.launch.armedAt,null);assert.equal(g.lights,0);
  run(g,120);run(g,15,{throttle:1});
  const from=d.distance;assert(g.launch.jumped);assert.equal(d.penalties,5);
  run(g,90);run(g,40,{throttle:1});assert.equal(d.distance,from);
  run(g,600,{throttle:1});
  assert.equal(g.classification().find(c=>c.id===d.id).penalty,5);
  assert(d.distance>from);assert.equal(d.penalties,5);
});

test('A held clutch survives pause and restore without a jump start or a running reaction clock',()=>{
  const g=race();run(g,250);
  const save=structuredClone(captureGame(g)),loaded=race({manualStart:false});
  restoreGame(loaded,save);resumeStart(loaded);
  run(loaded,180,{throttle:1});assert.equal(loaded.clock,g.clock);assert.equal(loaded.lights,g.lights);
  assert.match(startPrompt(loaded,'Clutch'),/resume/);
  run(g,400);run(loaded,400);assert.equal(g.state,'race');
  resumeStart(loaded);run(loaded,32,{});assert.equal(loaded.raceTime,g.raceTime);
  run(loaded,1);run(g,1);
  run(g,30,{throttle:1});run(loaded,30,{throttle:1});
  assert.deepEqual(captureGame(loaded),captureGame(g));
  const rolling=race();restoreGame(rolling,structuredClone(captureGame(g)));
  run(rolling,80,{throttle:.72});run(g,80,{throttle:.72});
  assert.deepEqual(captureGame(rolling),captureGame(g));
});

test('Launch grip rewards a progressive pedal and penalises a bog or wheelspin on dry and wet tarmac',()=>{
  const easy=launch(1,false,{manualStart:false}),good=launch(.68,true);
  assert(easy.time>2.4&&easy.time<2.9);assert(good.time>2.4&&good.time<2.8);
  const hot=launch(1,false),cold=launch(.25,false);
  assert(hot.time>good.time+.12&&cold.time>good.time+.12);
  assert(hot.spin>good.spin+.4);
  const wet=launch(.68,true,{weather:'rain'});
  assert(wet.time>good.time&&wet.spin>good.spin);
});

test('Presets and live bias preserve driver choices independently of graphics and assist customisation',t=>{
  const local=new Map(),before=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v)}});
  t.after(()=>{if(before)Object.defineProperty(globalThis,'localStorage',before);else delete globalThis.localStorage;});
  assert.equal(presetName(drivingSettings()),'Sport');
  choosePreset('Simulation');assert.equal(presetName(drivingSettings()),'Simulation');
  assert.deepEqual(assistsFor(drivingSettings()),{tc:0,steer:false,brake:false,abs:false});
  local.set('formula25.v1.abs','"on"');assert.equal(presetName(drivingSettings()),'Custom');
  choosePreset('Guided');assert(assistsFor(drivingSettings()).brake);assert.equal(drivingSettings().gearbox,'auto');
  assert.equal(local.size,7);
  const g=race();g.adjustBias(-1);
  assert.equal(g.player.bias,61);assert.equal(setupFor({bias:g.player.bias}).bias,61);
  assert.equal(comparison(present(g)),'BB 61%');
  for(let i=0;i<25;i++)g.adjustBias(1);
  assert.equal(g.player.bias,65);g.adjustBias();assert.equal(g.player.bias,56);
});
