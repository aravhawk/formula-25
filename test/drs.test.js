import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {GrandPrix,setupCircuit,FlyingLap,STEP} from '../src/racing.ts';
import {detect,allowed,updateWing,wingCountdown,moveFlap} from '../src/drs.ts';
import {restoreGame,captureGame} from '../src/checkpoint.ts';
import {Replay} from '../src/replay.ts';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const events=json('calendar');
const circuit=e=>setupCircuit(new Circuit(json(String(e.round).padStart(2,'0'))),e);
const track=circuit(events[0]),L=track.length;
const create=()=>new GrandPrix(track,events[0],3,'race',1);
function crossing(game,car,at,t){
  game.raceTime=t+.005;
  for(const other of game.players)other.oldDistance=other.distance;
  Object.assign(car,{oldDistance:at-.25,distance:at+.25,completed:Math.floor(at/game.track.length),speed:50});
  detect(game,.01);
}

test('Every activation zone is matched to a loop on the circuit, including those past the line',()=>{
  let count=0;
  for(const e of events){
    const t=circuit(e),g=new GrandPrix(t,e),d=g.player,r=g.ai[0];
    const zones=t.detectors.flatMap(p=>p.zones).sort();
    assert.deepEqual(zones,t.zones.map((z,i)=>i),e.city);
    for(const {at,zones} of t.detectors){
      const beam=at+t.length;
      assert(at>0&&at<t.length);
      crossing(g,r,beam,beam/55);crossing(g,d,beam,beam/55+.99);
      for(const i of zones){
        const start=d.drsGrants[i];
        const distance=start-beam;
        assert(distance>20&&distance<2200,e.city+' detection to activation '+distance);
        d.distance=start+.25;d.completed=Math.floor(start/t.length);
        g.intervalAhead=4;updateWing(g);
        assert(g.drsReady,e.city+' zone '+i);
        d.distance=start+t.zones[i][1]-t.zones[i][0]+.1;updateWing(g);assert(!g.drsReady);
        count++;
      }
    }
  }
  assert.equal(count,54);
});

test('One Melbourne reading covers the pit straight and the following straight even after a pass and a save',()=>{
  const g=create(),d=g.player,r=g.ai[0];
  const gate=track.detectors.at(-1).at;
  crossing(g,r,gate+L,175);crossing(g,d,gate+L,176);
  const resumed=create();restoreGame(resumed,structuredClone(captureGame(g)));
  const c=resumed.player;
  const first=track.zones[3][0]+L,second=track.zones[0][0]+2*L;
  c.distance=first-98;resumed.intervalAhead=5;
  assert.equal(wingCountdown(resumed),100);
  c.distance=first+5;updateWing(resumed);assert(resumed.drsReady);
  c.distance=2*L+150;c.completed=2;updateWing(resumed);assert(resumed.drsReady);
  c.distance=second-30;updateWing(resumed);assert(!resumed.drsReady);assert.equal(wingCountdown(resumed),30);
  c.distance=second+40;updateWing(resumed);assert(resumed.drsReady);
  c.pit={};updateWing(resumed);assert(!resumed.drsReady);
});

test('Backing over a detector makes the next forward crossing replace the old DRS reading',()=>{
  const g=create(),d=g.player,beam=L+track.detectors[0].at;
  crossing(g,g.ai[0],beam,127);crossing(g,d,beam,127.8);
  assert(d.drsGrants[1]>0);
  Object.assign(d,{oldDistance:beam+.02,distance:beam-.02,reverse:true});
  detect(g,.01);
  d.reverse=false;
  crossing(g,d,beam,135);
  assert.deepEqual(d.drsGrants.slice(1,3),[-1,-1]);
  crossing(g,g.ai[1],beam,135.8);
  assert(g.ai[1].drsGrants[1]>0);
});

test('Closing up after missing detection by one millisecond cannot unlock the wing',()=>{
  const g=create(),d=g.player,r=g.ai[0],beam=track.detectors[0].at+L;
  crossing(g,r,beam,127);crossing(g,d,beam,128.001);
  g.intervalAhead=.12;
  for(const index of [1,2]){
    d.distance=track.zones[index][0]+L+1;updateWing(g);
    assert(!g.drsReady);
    assert.equal(wingCountdown(g),0);
    assert(!allowed(g,d,index,true));
  }
});

test('A photo finish at detection is timed in crossing order and a pit car cannot provide DRS',()=>{
  const g=create(),d=g.player,r=g.ai[0],beam=track.detectors[0].at+L;
  g.raceTime=110;
  for(const c of g.players)c.oldDistance=c.distance;
  Object.assign(r,{oldDistance:beam-.51,distance:beam+.12,completed:1});
  Object.assign(d,{oldDistance:beam-.05,distance:beam+.70,completed:1});
  detect(g,.01);assert.equal(d.drsGrants[1],-1);assert(r.drsGrants[1]>0);
  d.pit={};crossing(g,d,beam+L,205);crossing(g,r,beam+L,205.8);
  assert.equal(r.drsGrants[1],-1);
  g.water=.3;d.pit=null;
  crossing(g,r,beam+2*L,305);crossing(g,d,beam+2*L,305.8);
  assert.equal(d.drsGrants[1],-1);
});

test('An incident further along the same straight disables the wing outside the local yellow distance',()=>{
  const g=create(),d=g.player,r=g.ai[0];
  g.state='race';g.raceTime=125;
  Object.assign(d,{distance:L+track.zones[1][0]+12,speed:61,completed:1});
  d.drsGrants=[-1,L+track.zones[1][0]];
  Object.assign(r,{distance:d.distance+412,reverse:true,speed:2});
  g.decide();assert(r.incident);assert.notEqual(g.flag,'yellow');assert(!g.drsReady);
});

test('A rolling actuator affects acceleration and replay preserves its intermediate position',()=>{
  const g=new FlyingLap(track,events[0]),d=g.player,r=new Replay();
  Object.assign(d,{distance:track.zones[1][0]+15,speed:65,drs:false});
  const other=new FlyingLap(track,events[0]).player;
  Object.assign(other,{distance:d.distance,speed:d.speed});
  r.record(g);
  d.drs=true;
  for(let i=0;i<8;i++){d.step(STEP,{throttle:1});other.step(STEP,{throttle:1});}
  assert(Math.abs(d.wingOpen-.5)<1e-8);assert(d.speed>other.speed);
  g.raceTime=8*STEP;r.record(g);
  const scene=r.scene(g);
  assert(Math.abs(r.seek(scene,4*STEP).wingOpen-.25)<1e-8);
  d.drs=false;moveFlap(d,.02);assert(d.wingOpen>0&&d.wingOpen<.5);
  moveFlap(d,.06);assert.equal(d.wingOpen,0);
});

test('A valid detection unlocks DRS again when a distant incident clears in the same zone',()=>{
  const g=create(),d=g.player,r=g.ai[0],beam=track.detectors[0].at+L;
  g.players=[d,r];g.ai=[r];g.order=[r,d];g.state='race';
  crossing(g,r,beam,110);crossing(g,d,beam,110.8);
  const start=track.zones[1][0]+L;
  g.raceTime=120;
  Object.assign(d,{distance:start+10,speed:60});
  Object.assign(r,{distance:start+422,speed:62});
  g.decide();assert(g.drsReady);
  r.reverse=true;r.speed=2;g.decide();
  assert(g.zoneCaution[1]);assert.notEqual(g.flag,'yellow');assert(!g.drsReady);
  r.reverse=false;r.speed=45;g.raceTime+=1;d.distance+=60;g.decide();
  assert(allowed(g,d,1,false));
  assert(g.drsReady);
});
