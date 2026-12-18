import {present} from "./replay.js";
import {comparison,status} from "../src/ui/telemetry.ts";
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/sim/circuit.ts';
import {GrandPrix,FlyingLap,setupCircuit,STEP} from '../src/sim/racing.ts';
import {trackLimits,outside,obstruction,flagMessage} from '../src/sim/race-control.ts';
import {captureGame,restoreGame} from '../src/sim/checkpoint.ts';
import {Replay} from './replay.js';
import {mergeLane,PIT_EXIT,exitStripe,scheduledStop} from '../src/sim/pit-lane.ts';
import {control} from './driver.js';

const json=name=>JSON.parse(readFileSync(new URL('../src/tracks/'+name+'.json',import.meta.url)));
const events=json('calendar'),event=events[0],track=setupCircuit(new Circuit(json('01')),event);
const race=(laps=3,setup={})=>new GrandPrix(track,event,laps,'race',0,setup);
function pair(){
  const g=race(),d=g.player,r=g.ai[0];
  g.players=[d,r];g.order=[d,r];g.ai=[r];g.state='race';g.raceTime=5;
  return {g,d,r};
}

test('Local yellows react to a stopped car across the timing line and clear after the driver recovers',()=>{
  const {g,d,r}=pair(),l=track.length;
  Object.assign(d,{speed:65,distance:l-67,completed:0});r.distance=40;
  g.decide();assert.equal(g.flag,'');
  g.raceTime+=1;g.decide();assert.equal(g.flag,'yellow');
  assert.equal(obstruction(g,d.distance),107);assert.equal(obstruction(g,r.distance,r),Infinity);
  assert.equal(obstruction(g,l-410),Infinity);
  assert.match(flagMessage(g),/110 m/);
  assert.equal(status(present(g)),'YELLOW');
  r.speed=30;g.raceTime+=1;g.decide();
  assert.equal(g.flag,'green');
  g.raceTime+=2;g.decide();assert.equal(g.flag,'');
  r.speed=0;r.pit={};g.decide();g.raceTime+=2;g.decide();assert.equal(g.flag,'');
});

test('A local yellow closes DRS for either car, slowing approaching rivals and persisting in the replay',()=>{
  const {g,d,r}=pair(),replay=new Replay();
  const start=track.length+track.zones[0][0]+10;
  Object.assign(d,{distance:start,completed:1,offset:-2,speed:65});
  Object.assign(r,{distance:start+30,speed:64,offset:2,completed:1});g.decide();
  assert(g.drsReady);r.reverse=true;r.speed=3;g.decide();
  assert(!g.drsReady);assert.equal(g.flag,'yellow');replay.record(g);
  r.reverse=false;r.distance=start-80;r.speed=58;d.speed=60;
  g.raceTime+=1;g.decide();const pace=r.targetSpeed;
  g.raceTime+=2;d.reverse=true;d.speed=2;g.decide();
  assert(!r.drs);assert(r.targetSpeed<pace);replay.record(g);
  const scene=replay.scene(g);replay.seek(scene,0);
  assert.equal(scene.flag,'yellow');assert(scene.ai[0].incident);
  assert.equal(status(scene),'YELLOW');
  replay.seek(scene,replay.duration);assert(scene.player.incident);assert(!scene.ai[0].incident);
});

test('Blue flags distinguish a lapping car from a position battle and never override danger',()=>{
  const {g,d,r}=pair();
  Object.assign(d,{distance:900,speed:36});Object.assign(r,{distance:862,speed:54});
  g.decide();assert.equal(g.flag,'');
  r.distance+=track.length;g.decide();assert.equal(g.flag,'blue');
  r.distance+=54;g.decide();assert.equal(g.flag,'');
  r.distance-=54;r.pit={};g.decide();assert.equal(g.flag,'');
  r.pit=null;
  g.players.push({...r,id:'SLOW',distance:970,reverse:true});g.decide();
  assert.equal(g.flag,'yellow');
});

test('A single wheel still touching the line keeps the qualifying lap alive, even with the body rotated',()=>{
  const g=new FlyingLap(track,event),d=g.player;
  d.offset=track.width+.91;assert(!outside(track,d));
  d.offset=track.width+1.15;assert(outside(track,d));
  d.bodyYaw=.22;assert(!outside(track,d));
  d.offset*=-1;assert(!outside(track,d));
  d.bodyYaw=0;g.tick(STEP);
  assert.equal(g.invalid,'Track limits');assert.equal(comparison(present(g)),'Lap invalid');
  d.offset=0;g.tick(STEP);assert(g.invalid);
  const practice=new FlyingLap(track,event);practice.practice=true;
  practice.player.contacts=1;practice.tick(STEP);assert.equal(practice.invalid,'');
});

test('Track limits register once per excursion, after rejoining, and add time only at classification',()=>{
  const g=race(),d=g.player;g.state='race';d.speed=48;d.distance=450;
  const leave=()=>{
    g.raceTime+=5;d.offset=track.width+1.1;trackLimits(g);
    for(let i=0;i<10;i++){g.raceTime+=.05;d.distance+=2.4;trackLimits(g);}
  };
  const rejoin=()=>{d.offset=0;trackLimits(g);};
  leave();d.fieldContact=true;rejoin();d.fieldContact=false;
  d.pit={};leave();d.pit=null;rejoin();
  d.speed=5;leave();rejoin();d.speed=48;
  assert.equal(g.warnings,0);
  for(let i=0;i<3;i++){leave();rejoin();}
  assert.equal(g.warnings,3);assert.equal(d.penalties,0);
  leave();assert.equal(g.warnings,3);
  const next=race();restoreGame(next,structuredClone(captureGame(g)));
  next.player.offset=0;trackLimits(next);trackLimits(next);
  assert.equal(next.warnings,4);assert.equal(next.player.penalties,5);
  d.finishTime=100;d.completed=3;g.ai.forEach((c,i)=>{c.finishTime=101+i;c.completed=3;});
  trackLimits(g);
  const row=g.classification().find(r=>r.id===d.id);
  assert.equal(row.penalty,5);assert.equal(row.time,105);assert.equal(row.position,5);assert.equal(d.finishTime,100);
});

test('An exiting car follows its side of the blend line as faster traffic passes at Monaco',()=>{
  const e=events[7],t=setupCircuit(new Circuit(json('08')),e),g=new GrandPrix(t,e,3,'race',0);
  const d=g.player,r=g.ai[0],l=t.length;
  g.state='race';g.raceTime=58;g.ai=[r];g.players=[d,r];g.order=[d,r];
  Object.assign(d,{distance:l+50,speed:22,offset:mergeLane(t,50),completed:1,
    pit:{entry:l-265,serviced:true,stopAt:125,moving:true,hold:3,exit:PIT_EXIT+265}});
  Object.assign(r,{speed:62,distance:l-33,offset:2.5});
  let alongside=false;
  for(let i=0;i<6/STEP&&d.pit;i++){
    g.tick(STEP);
    assert(d.offset-exitStripe(t,d.distance-l)>1.45);
    assert(!d.fieldContact&&!d.railContact);
    if(Math.abs(d.distance-r.distance)<2)alongside=true;
  }
  assert(alongside);assert.equal(d.pit,null);assert(d.offset<t.width-1.4);assert(r.distance>d.distance);
});

test('Once a driver commits to a drying-track stop, a team-mate entering the box cannot cancel it',()=>{
  const g=race(3,{weather:'clearing'});
  g.raceTime=g.drying.crossover;g.state='race';
  const car=g.ai.find(c=>scheduledStop(g,c));assert(car);
  car.distance=track.length-370;g.decide();assert(car.boxing);
  const mate=g.players.find(c=>c!==car&&c.team===car.team);
  mate.pit={serviced:false};g.raceTime-=40;g.decide();assert(car.boxing);
  car.completed++;car.distance+=track.length;g.decide();assert(!car.boxing);
});

test('Fuel changes corner entry and a lower wing moves braking earlier without changing the rival reference',()=>{
  const g=race(event.laps),low=race(event.laps,{wing:'speed'}),t=track;
  const sample=Array.from({length:Math.floor(t.length/5)},(_,i)=>i*5);
  const full=sample.map(x=>g.pace(x)),light=sample.map(x=>g.referencePace(x));
  assert(full.some((v,i)=>v<light[i]-2));assert(full.every((v,i)=>v<=light[i]+.01));
  assert(sample.some((x,i)=>low.pace(x)<full[i]-1));
  assert.deepEqual(sample.map(x=>low.referencePace(x)),light);
  g.player.fuel=5;assert.deepEqual(sample.map(x=>g.pace(x)),light);
  const save=structuredClone(captureGame(g));assert(!('fullPace' in save.race));
});

test('A worn medium set can brake from the Yas Marina sweeper into the late hairpin on a full fuel stint',()=>{
  const e=events[23],t=setupCircuit(new Circuit(json('24')),e),g=new GrandPrix(t,e,e.laps),d=g.player;
  g.players=g.order=[d];g.ai=[];g.state='race';
  Object.assign(d,{fuel:70,wear:.45,distance:3650,offset:t.at(3650).line,speed:g.pace(3650)*.92});
  d.tyres.wear.fill(d.wear);d.tyres.temp.fill(93);d.updateGear();
  for(let i=0;i<35/STEP&&d.distance<4415;i++){
    g.tick(STEP,control(g));assert(!outside(t,d));assert(!d.contacts);
  }
  assert(d.distance>4414);
});
