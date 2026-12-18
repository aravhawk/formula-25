import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/sim/circuit.ts';
import {GrandPrix,setupCircuit,STEP} from '../src/sim/racing.ts';
import {captureGame,restoreGame} from '../src/sim/checkpoint.ts';
import {PIT_ENTRY,PIT_LIMIT,PIT_LINE,pitBay,boxStation,pitStep,jackHeight,wheelTravel} from '../src/sim/pit-lane.ts';
import {control} from './driver.js';

const json=name=>JSON.parse(readFileSync(new URL('../src/tracks/'+name+'.json',import.meta.url)));
const events=json('calendar');
function race(round=1){
  const event=events[round-1],track=setupCircuit(new Circuit(json(String(round).padStart(2,'0'))),event);
  const game=new GrandPrix(track,event,3,'race',0);
  game.state='race';game.raceTime=50;
  return game;
}

test('A complete field can queue, share ten team boxes and merge without contact',()=>{
  for(const round of [1,8,14]){
    const g=race(round),L=g.track.length,served=new Set();
    for(const [i,c] of g.players.entries())Object.assign(c,{distance:L-640-12*i,speed:42,offset:0,requested:true});
    g.player.updateGear();
    for(let i=0;i<80/STEP;i++){
      g.tick(STEP,control(g));
      const occupied=new Set();
      for(const c of g.players){
        if(!c.pit)continue;
        assert(!c.fieldContact&&!c.railContact,c.id+' contact in pit lane');
        if(c.pit.serviced)assert(c.speed<=PIT_LIMIT+.01);
        if(!c.pit.hold||c.pit.moving)continue;
        assert(!occupied.has(c.team),'Two cars in '+c.team+' box');
        occupied.add(c.team);served.add(c.id);
        assert.equal(c.speed,0);
        assert(Math.abs(c.distance-L-boxStation(g.event,c.team))<.01);
        assert(Math.abs(c.offset-pitBay(g.track))<.01);
      }
      if(g.players.every(c=>c.distance>L+150))break;
    }
    assert.equal(served.size,20);
    assert(g.players.every(c=>!c.pit&&c.stops===1&&c.distance>L+150));
  }
});

test('A rolling queue inside the desired headway slows progressively, without an instant stop',()=>{
  const g=race(14),L=g.track.length,lead=g.ai[0],car=g.player;
  Object.assign(car,{speed:40,distance:L-PIT_ENTRY,offset:4.3,requested:true});
  Object.assign(lead,{speed:40,distance:car.distance+5.7,offset:5.3,requested:true});
  g.players=[lead,car];
  pitStep(g,car,STEP);
  assert(car.pit);
  assert(car.speed<40&&car.speed>39.5);
  assert(car.distance>L-PIT_ENTRY);
});

test('Baku traffic clears the pit approach when a faster rival already overlaps on the right',()=>{
  const g=race(17),L=g.track.length,[entering,passing]=g.ai;
  g.ai=[entering,passing];g.players=[g.player,...g.ai];g.order=g.players.slice();
  g.player.distance=500;
  Object.assign(entering,{distance:L-PIT_ENTRY-198,speed:65,offset:-4.3,requested:true});
  Object.assign(passing,{distance:entering.distance+L-2,speed:77,offset:-1.6,completed:1});
  g.decide();
  assert(passing.targetSpeed>entering.speed);
  for(let i=0;i<7/STEP;i++){
    g.tick(STEP,{});
    assert(!entering.fieldContact&&!passing.fieldContact);
  }
  assert(entering.pit&&entering.offset>g.track.width);
  assert(passing.distance-entering.distance-L>20);
});

test('A stopped queue at pit entry restarts with a car alongside and another directly behind',()=>{
  const g=race(17),L=g.track.length,[entering,passing,following]=g.ai;
  g.ai=[entering,passing,following];g.players=[g.player,...g.ai];g.order=g.players.slice();
  g.player.distance=500;
  Object.assign(entering,{distance:L-PIT_ENTRY,speed:0,offset:-.46,requested:true});
  assert(pitStep(g,entering,STEP));
  entering.pit.blend=0;
  const station=L-PIT_ENTRY+48.62;
  entering.distance=station;
  Object.assign(passing,{distance:station-1.24,speed:0,offset:2.36});
  Object.assign(following,{distance:station-5.2,speed:0,offset:-.22});
  for(let i=0;i<6/STEP;i++){
    g.tick(STEP,{});
    assert(!entering.fieldContact&&!passing.fieldContact&&!following.fieldContact);
  }
  assert(entering.offset>g.track.width);
  assert(g.ai.every(car=>car.distance>station+30));
});

test('A late Montréal pit call tucks in behind the car on the right before turning into the lane',()=>{
  const g=race(10),d=g.player,other=g.ai[0],L=g.track.length;
  g.players=[d,other];g.ai=[other];g.order=g.players.slice();
  Object.assign(d,{distance:L-PIT_ENTRY,speed:31,offset:1.95,requested:true});
  Object.assign(other,{distance:d.distance+1.55,speed:25.8,offset:5.37});
  let angle=0;
  for(let i=0;i<5/STEP;i++){
    other.distance+=other.speed*STEP;
    assert(pitStep(g,d,STEP));
    if(other.distance-d.distance<6)assert(Math.abs(d.offset-1.95)<1e-6);
    angle=Math.max(angle,Math.abs(d.heading));
    if(d.distance>=L-PIT_LINE)break;
  }
  assert(d.distance>=L-PIT_LINE&&d.offset>g.track.width+1.5);
  assert(d.speed<=PIT_LIMIT+.01);
  assert(angle<.26);
});

test('At Austin a lapped car falling back on the right keeps its lane until both wings are clear',()=>{
  const g=race(19),d=g.player,other=g.ai[0],L=g.track.length;
  g.players=[d,other];g.ai=[other];g.order=g.players.slice();
  Object.assign(d,{distance:3*L-PIT_ENTRY,speed:36,offset:1.84,requested:true});
  Object.assign(other,{distance:L-PIT_ENTRY-2.45,speed:27,offset:4.53});
  for(let i=0;i<5/STEP&&d.distance<3*L-PIT_LINE;i++){
    assert(pitStep(g,d,STEP));
    if(d.distance-other.distance-2*L<5.5)assert(Math.abs(d.offset-1.84)<1e-6);
    other.speed=Math.max(19,other.speed-11*STEP);
    other.distance+=other.speed*STEP;
  }
  assert(d.distance>=3*L-PIT_LINE&&d.offset>g.track.width+1.5);
  assert(d.speed<=PIT_LIMIT+.01);
});

test('A rival stays alongside a car still on the road after automatic pit entry starts',()=>{
  const g=race(19),d=g.player,other=g.ai[0],L=g.track.length;
  g.players=[d,other];g.ai=[other];g.order=g.players.slice();
  Object.assign(d,{distance:3*L-PIT_ENTRY,speed:36,offset:1.84,requested:true});
  Object.assign(other,{distance:L-PIT_ENTRY-2.45,speed:27,offset:5.04,steerVelocity:-1.5});
  d.updateGear();
  for(let i=0;i<5/STEP&&d.distance<3*L-PIT_LINE;i++){
    g.tick(STEP,{});
    assert(!d.fieldContact);
    if(d.offset<=1.84&&d.distance-other.distance-2*L<5.5)assert(other.targetLane>d.offset+2);
  }
  assert(d.distance>=3*L-PIT_LINE&&d.offset>g.track.width+1.5);
});

test('Boxing from race speed reaches the painted limiter line without a rival cutting across',()=>{
  for(const round of [1,5,18,23]){
    const g=race(round),L=g.track.length,d=g.player;
    for(const [i,c] of g.players.entries())Object.assign(c,{distance:L-640-12*i,speed:54,offset:0});
    d.updateGear();g.requestPit();
    let steering=0,atLine=false;
    for(let i=0;i<50/STEP&&!d.stops;i++){
      g.tick(STEP,control(g));
      if(!d.pit)continue;
      assert(!d.fieldContact,'Contact entering pits in round '+round);
      steering=Math.max(steering,Math.abs(d.suspension.steerAngle));
      if(d.distance>=L-PIT_LINE){
        atLine=true;assert(d.speed<=PIT_LIMIT+.01);
      }
    }
    assert(steering>.01);assert(atLine);assert.equal(d.stops,1);
  }
});

test('A serviced car holds for traffic across a save and resumes without a second service',()=>{
  const g=race(),d=g.player,other=g.ai.find(c=>c.team!==d.team);
  Object.assign(d,{distance:g.track.length-253,speed:49,requested:true,damage:.5});
  for(let i=0;i<20/STEP&&!d.pit?.serviced;i++)pitStep(g,d,STEP);
  assert(d.pit.serviced);assert(d.pit.hold>=4.55);
  assert.equal(d.damage,0);assert.equal(d.tyre,'HARD');assert.equal(d.stops,1);
  Object.assign(other,{distance:d.distance-14,speed:20,offset:g.track.width+1.78,pit:{compound:'HARD'}});
  pitStep(g,d,STEP);assert.equal(d.speed,0);assert(!d.pit.moving);
  const next=race();restoreGame(next,structuredClone(captureGame(g)));
  const car=next.player,traffic=next.ai.find(c=>c.id===other.id);
  pitStep(next,car,STEP);assert.equal(car.speed,0);
  traffic.distance=car.distance+15;
  pitStep(next,car,STEP);assert(car.pit.moving);assert(car.speed>0);assert.equal(car.stops,1);
});

test('Wheels are pulled out only while the car is on the jacks',()=>{
  for(const hold of [0,.1,.5,.8,1.2,1.6,2,2.55]){
    const pit={hold,duration:2.55};
    for(let i=0;i<4;i++){
      if(hold===1.2)assert(wheelTravel(pit,i)>.4);
      if(wheelTravel(pit,i)>0)assert(jackHeight(pit)>.07);
      if(hold===0||hold===2.55)assert.equal(jackHeight(pit),0);
    }
  }
});
