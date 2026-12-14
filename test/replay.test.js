import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.js';
import {captureGame} from '../src/checkpoint.js';
import {FlyingLap,GrandPrix,setupCircuit,STEP} from '../src/racing.js';
import {DriverView} from '../src/driver-view.js';
import {Plumes} from '../src/atmosphere.js';
import {Scene} from 'three';
import {Replay} from '../src/replay.js';
import {reviewTrace} from '../src/lap-review.js';
import {TimeTrial} from '../src/time-trial.js';
import {WHEEL_RADIUS} from '../src/suspension.js';
import {wrap} from '../src/physics.js';
import {control} from './driver.js';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const events=json('calendar'),venue=events[0];
const track=setupCircuit(new Circuit(json('01')),venue);
const near=(value,target)=>assert(Math.abs(value-target)<1e-7,value+' != '+target);

test('Repeated seeks restore the same spray without writing to the wet race',()=>{
  const g=new GrandPrix(track,venue,3,'race',2,{weather:'rain'}),r=new Replay();
  const mist=new Plumes(new Scene(),false);
  g.state='race';
  for(let i=0;i<=72;i++){
    g.raceTime=i/30;
    for(const car of g.players){car.speed=62;car.distance+=car.speed/30;}
    r.record(g);
  }
  const scene=r.scene(g),live=structuredClone(captureGame(g));
  mist.rebuild(r,scene,1.32);
  const attrs=mist.geometry.attributes;
  assert(mist.cursor>0);
  const first=attrs.centre.array.slice(),birth=attrs.birth.array.slice();
  mist.rebuild(r,scene,0);
  assert(attrs.birth.array.every(t=>t<0));
  mist.rebuild(r,scene,1.32);
  assert.deepEqual(attrs.centre.array,first);assert.deepEqual(attrs.birth.array,birth);
  assert.deepEqual(captureGame(g),live);
});

test('A flying lap can be inspected from the start against a faster ghost at matching distances',()=>{
  const g=new TimeTrial(track,venue,{}),r=new Replay(),d=g.player;
  const fly=skill=>{
    r.record(g);
    for(let i=0;i<220/STEP&&g.state!=='finished';i++){
      g.tick(STEP,control(g,{skill}));r.record(g);
    }
  };
  fly(.96);
  assert(!g.invalid&&r.duration>70&&r.duration<120);
  assert.equal(r.at(0).time,0);near(r.duration,g.raceTime);
  const pose=r.scene(g);
  near(r.seek(pose,0).distance,0);
  const end=r.seek(pose,r.duration);
  near(end.distance,d.distance);
  const live=structuredClone(captureGame(g));
  const trace=reviewTrace(g,r);
  assert.deepEqual(trace.splits.map(s=>s.section),[1,2,3]);
  assert.equal(trace.points[0].x,0);near(trace.points.at(-1).x,1);
  assert(trace.points.some(p=>p.brake>.6)&&trace.points.some(p=>p.throttle>.9));
  assert(trace.points.every(p=>p.reference===null));
  assert.deepEqual(captureGame(g),live);
  const ghost={time:d.lapTimes[0]*.95,trace:g.trace.map((v,i)=>i%3?v:v*.95)};
  const compared=reviewTrace({...g,ghost},r);
  assert(compared.points.every(p=>p.reference>0&&p.reference<420));
  assert(compared.points.filter(p=>p.reference>p.speed).length>r.size*.8);
});

test('Solo review stays bounded even if the driver stops for several minutes',()=>{
  const g=new FlyingLap(track,venue),r=new Replay();
  for(let i=0;i<=270*30;i++){g.raceTime=i/30;r.record(g);}
  assert.equal(r.frames.length,7201);near(r.at(0).time,30);near(r.duration,240);
});

test('Replay retains twenty seconds across repeated wraps, including a partial final sample',()=>{
  const g=new GrandPrix(track,venue),r=new Replay();
  r.record(g);assert.equal(r.size,0);
  g.state='race';g.practice=true;r.record(g);assert.equal(r.size,0);
  g.practice=false;
  for(let i=0;i<=60*120;i++){
    g.raceTime=i*STEP;g.player.distance=i*.5;r.record(g);
  }
  assert.equal(r.size,601);assert.equal(r.frames.length,601);near(r.duration,20);
  const scene=r.scene(g);
  near(r.seek(scene,-5).distance,2400);near(r.seek(scene,2.5).distance,2550);
  near(r.seek(scene,99).distance,3600);
  g.raceTime+=STEP;g.player.distance+=.5;g.state='finished';
  r.record(g);r.record(g);
  near(r.seek(scene,r.duration).distance,3600.5);near(scene.raceTime,g.raceTime);
  assert.equal(r.frames.length,601);
});

test('A replay isolates the field, timing and all four contact patches from a live race',()=>{
  const g=new GrandPrix(track,venue,3,'race',3,{weather:'rain'}),r=new Replay();
  for(let i=0;i<120*14;i++){g.tick(STEP,control(g));r.record(g);}
  const before=structuredClone(captureGame(g)),scene=r.scene(g);
  assert.equal(scene.ai.length,19);assert.notEqual(scene.player,g.player);
  assert.deepEqual(scene.players.map(c=>c.id),g.players.map(c=>c.id));
  for(const t of [4,0,1,3.333,7,2,r.duration]){
    const d=r.seek(scene,t);
    assert.equal(d.circuit,g.track);
    assert(scene.players.every(c=>Number.isFinite(c.distance+c.offset+c.speed)));
    assert(d.suspension.contacts.every(Number.isFinite));
    assert(d.suspension.rotation.every(Number.isFinite));
    assert.equal(scene.ai[0].renderDistance,undefined);
  }
  scene.player.suspension.contacts[0]=123;scene.player.suspension.rotation[2]=123;
  scene.player.gear=7;scene.ai[0].offset=600;
  assert.deepEqual(captureGame(g),before);
});

test('Slow motion follows yaw across the wrap, a locked front wheel and several turns per sample',()=>{
  const g=new FlyingLap(track,venue),r=new Replay(),d=g.player;
  const turn=90/30/WHEEL_RADIUS;
  d.heading=Math.PI-.04;d.bodyYaw=0;d.yawRate=0;d.speed=90;d.gear=7;
  d.tyres.locked[0]=1;d.tyres.lock=1;
  r.record(g);
  g.raceTime=1/30;d.heading=-Math.PI+.04;d.gear=8;
  d.suspension.contacts[0]=.052;d.suspension.rotation.fill(wrap(-turn),1);
  r.record(g);
  const scene=r.scene(g),pose=r.seek(scene,1/60);
  near(pose.heading,Math.PI);near(pose.suspension.contacts[0],.026);
  near(pose.suspension.rotation[0],0);
  near(pose.suspension.tread[0],0);
  near(pose.suspension.tread[1],d.speed);
  for(let i=1;i<4;i++)near(pose.suspension.rotation[i],-turn*.5);
  assert.equal(r.seek(scene,0).gear,7);assert.equal(r.seek(scene,r.duration).gear,8);
});

test('Pit activity stays at the recorded time after vehicles rejoin on different tyres',()=>{
  const g=new GrandPrix(track,venue),r=new Replay(),d=g.player;
  g.state='race';d.pit={hold:1.3,serviced:false};g.ai[0].pit={hold:.6,serviced:false};
  r.record(g);
  d.pit.serviced=true;g.ai[0].pit.hold=2;
  d.pit=null;d.tyre='HARD';g.raceTime=1/30;r.record(g);
  const scene=r.scene(g);
  r.seek(scene,0);assert.equal(scene.player.pit.serviced,false);
  assert.equal(scene.player.tyre,'MEDIUM');near(scene.ai[0].pit.hold,.6);
  r.seek(scene,r.duration);assert.equal(scene.player.pit,null);
  assert.equal(scene.player.tyre,'HARD');near(scene.ai[0].pit.hold,2);
});

test('Scrubbing over hills, hairpins and the timing line keeps the replay at driver eye level',()=>{
  for(const round of [1,8,13,22]){
    const e=events[round-1],circuit=setupCircuit(new Circuit(json(String(round).padStart(2,'0'))),e);
    const g=new FlyingLap(circuit,e),r=new Replay(),eye=new DriverView(true);
    const scene=r.scene(g),live=new DriverView(true);
    for(let distance=-160;distance<circuit.length+120;distance+=17){
      g.raceTime+=1/30;
      const frame=circuit.at(distance),offset=frame.line;
      Object.assign(g.player,{distance,offset,yawRate:frame.curvature*g.pace(distance)});
      live.update(g.player,0);r.record(g);eye.update(r.seek(scene,r.duration),0);
      const [x,y,z]=circuit.position(distance,offset,.91);
      near(Math.hypot(eye.x-x,eye.z-z),.42);
      assert(Math.abs(eye.y-y)<.1);
      near(eye.yaw,live.yaw);
    }
  }
});
