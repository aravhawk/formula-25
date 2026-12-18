import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/sim/circuit.ts';
import {GrandPrix,FlyingLap,setupCircuit,STEP} from '../src/sim/racing.ts';
import {captureGame,restoreGame} from '../src/sim/checkpoint.ts';
import {scheduledStop} from '../src/sim/pit-lane.ts';
import {conditions} from '../src/sim/setup.ts';
import {tyreMargin} from '../src/sim/tyres.ts';
import {Replay} from './replay.js';
import {laneWater,clearingPlan,strategyNote,updateWeather,waterAt} from '../src/sim/weather.ts';
import {sprayLoad,thrownWater} from '../src/sim/surface.ts';
import {control} from './driver.js';

const json=name=>JSON.parse(readFileSync(new URL('../src/tracks/'+name+'.json',import.meta.url)));
const events=json('calendar'),event=events[0],track=setupCircuit(new Circuit(json('01')),event);
const setup={weather:'clearing'},race=(laps=3)=>new GrandPrix(track,event,laps,'race',2,setup);
const advance=(game,time)=>{game.raceTime=time;updateWeather(game);};

test('Spray falls away out of the wake, past the rival and on the drying line',()=>{
  const g=race(),d=g.player,c=g.ai[0];
  d.distance=track.length-6;d.offset=0;
  Object.assign(c,{speed:68,distance:4,offset:0});
  const wake=sprayLoad(g,d);
  assert(wake>.29&&wake<g.water);
  c.offset=2;assert(sprayLoad(g,d)<wake);
  c.offset=3.5;assert.equal(sprayLoad(g,d),0);
  c.offset=0;c.distance=d.distance-3;assert.equal(sprayLoad(g,d),0);
  c.distance=d.distance+10;c.pit={};assert.equal(sprayLoad(g,d),0);
  c.pit=null;
  advance(g,g.drying.crossover);
  c.offset=track.at(c.distance).line;
  const drying=thrownWater(g,c);
  c.offset+=3;
  assert(thrownWater(g,c)>drying*2);
  advance(g,g.drying.end);assert.equal(sprayLoad(g,d),0);
});

test('The Monaco tunnel reduces tyre spray, including in a queue of cars',()=>{
  const event=events[7],t=setupCircuit(new Circuit(json('08')),event);
  const g=new GrandPrix(t,event,3,'race',3,{weather:'rain'}),d=g.player;
  function convoy(at){
    d.distance=t.length*at;
    for(const [i,c] of g.ai.entries())Object.assign(c,{speed:60,distance:d.distance+7+i*8,offset:d.offset});
    return sprayLoad(g,d);
  }
  const open=convoy(.28),inside=convoy(.45);
  assert(open>.7&&open<=1);
  assert(inside>0&&inside<open*.32);
});

test('The rain ends before the asphalt dries, for every circuit and event length',()=>{
  for(const e of events){
    const t=new Circuit(json(String(e.round).padStart(2,'0')));
    for(const laps of [1,3,Math.ceil(e.laps/2),e.laps]){
      const plan=clearingPlan(t,laps);
      assert(plan.rainEnd>0&&plan.rainEnd<plan.start&&plan.start<plan.crossover&&plan.crossover<plan.end);
      assert(plan.end<plan.lap*laps);
      assert.equal(waterAt(plan,plan.rainEnd),conditions.clearing.water);
      assert.equal(waterAt(plan,plan.end+STEP),0);
      let depth=1;
      for(let i=0;i<=100;i++){
        const water=waterAt(plan,plan.start+plan.span*i/100);
        assert(water<=depth&&water>=0);
        depth=water;
      }
    }
  }
});

test('The rubbered path dries first and grip, speed guidance and DRS respond to the surface',()=>{
  const g=new FlyingLap(track,event,setup),d=g.player,p=g.drying;
  const [a,b]=track.zones[0];d.distance=(a+b)/2;
  g.decide();assert(!g.drsReady);assert.equal(d.tyre,'INTER');
  const wetPace=g.pace(355);
  advance(g,p.rainEnd);assert.equal(g.rain,0);assert(g.water>0);
  assert.match(strategyNote(g),/Rain has stopped/);
  advance(g,p.crossover);
  assert(laneWater(g.water,g.dryLine,.75)<.10);
  assert(laneWater(g.water,g.dryLine,-3)>.18);
  assert(g.pace(355)>wetPace);
  g.decide();assert(!g.drsReady);
  advance(g,p.end+.1);g.decide();
  assert.equal(g.water,0);assert.equal(d.water,0);assert.equal(d.trackTemp,30);assert(g.drsReady);
  d.tyres.temp.fill(128);
  assert(tyreMargin(g)<.88);
  const hot=g.pace(355);
  d.tyre='SOFT';d.tyres.reset(d.tyre);
  assert(g.pace(355)>hot*1.1);
  assert.equal(tyreMargin(g),1);
});

test('A three-lap shower splits rival strategies. A single lap never sends them into the pits',()=>{
  const g=race();
  assert(g.players.every(c=>c.tyre==='INTER'));assert.equal(g.nextTyre,'SOFT');
  assert(!g.ai.some(c=>scheduledStop(g,c)));
  advance(g,g.drying.crossover);
  const box=g.ai.filter(c=>scheduledStop(g,c));
  assert(box.length>0&&box.length<g.ai.length);
  const sprint=race(1);
  advance(sprint,sprint.drying.end);
  assert(!sprint.ai.some(c=>scheduledStop(sprint,c)));
});

test('Resuming in drying conditions reproduces the crossover on the same physics step',()=>{
  const g=race(),d=g.player;
  while(g.raceTime<g.drying.crossover-.5)g.tick(STEP,control(g));
  const save=structuredClone(captureGame(g)),loaded=race();
  assert(!('drying' in save.race));restoreGame(loaded,save);
  assert.deepEqual(captureGame(loaded),save);
  for(let i=0;i<360;i++){
    const input=control(g);g.tick(STEP,input);loaded.tick(STEP,input);
  }
  assert.deepEqual(captureGame(loaded),captureGame(g));
  assert(d.trackTemp>23&&d.trackTemp<30);
});

test('Scrubbing a replay reverses the weather without changing race state',()=>{
  const g=race(),r=new Replay();g.state='race';
  const p=g.drying;
  for(let i=0;i<=360;i++){
    advance(g,p.rainEnd-4+i/30);r.record(g);
  }
  const live=structuredClone(captureGame(g)),scene=r.scene(g);
  r.seek(scene,0);assert(scene.rain>0);assert.equal(scene.dryLine,0);
  r.seek(scene,r.duration);assert.equal(scene.rain,0);assert(scene.dryLine>0);
  assert.equal(scene.player.water,scene.water);
  assert.deepEqual(captureGame(g),live);
});

test('A drying race permits a tyre change, a clean rejoin and a complete classification',()=>{
  const g=race(),d=g.player;
  for(let i=0;i<120*500&&g.state!=='finished';i++){
    if(!d.stops&&!d.pit&&!d.requested&&g.raceTime>g.drying.crossover-35)g.requestPit();
    g.tick(STEP,control(g));
    if(d.pit)assert(!d.solidContact&&!d.fieldContact);
  }
  assert.equal(g.state,'finished');assert.equal(d.stops,1);assert.equal(d.tyre,'SOFT');
  assert.equal(d.contacts,0);assert.equal(g.water,0);
  const water=g.water,temperature=d.trackTemp;
  g.settle();
  assert.equal(g.water,water);assert.equal(d.trackTemp,temperature);
  assert(g.players.every(c=>Number.isFinite(c.finishTime)));
  assert(g.ai.some(c=>c.used.has('SOFT'))&&g.ai.some(c=>!c.stops));
});
