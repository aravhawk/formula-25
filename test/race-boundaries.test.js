import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {GrandPrix,setupCircuit,STEP} from '../src/racing.ts';
import {boxStation,PIT_ENTRY,PIT_EXIT,PIT_LIMIT,pitStep} from '../src/pit-lane.ts';
import {comparison} from '../src/hud.ts';
import {timingRows} from '../src/race-timing.ts';
import {recordCrossing} from '../src/timing.ts';
import {Replay} from '../src/replay.ts';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const event=json('calendar')[0],track=setupCircuit(new Circuit(json('01')),event),L=track.length;
function race(){
  const g=new GrandPrix(track,event,3);
  g.state='race';g.raceTime=60;
  return g;
}

test('A teammate braking to the minimum queue gap cannot trap the serviced car in its box',()=>{
  const g=race(),lead=g.player,mate=g.ai.find(c=>c.team===lead.team);
  g.ai=[mate];g.players=[lead,mate];g.order=g.players.slice();
  const box=L+boxStation(event,lead.team);
  for(const car of g.players){
    Object.assign(car,{distance:L-PIT_ENTRY,speed:38,offset:4,requested:true});
    assert(pitStep(g,car,STEP));
    car.distance=box-(car===lead?0:6.35);
    car.speed=car===lead?0:8;
    pitStep(g,car,STEP);
  }
  let queued=false;
  for(let i=0;i<35/STEP&&mate.pit;i++){
    g.tick(STEP);
    if(lead.pit?.hold&&mate.speed===0&&lead.distance-mate.distance<5.8)queued=true;
    assert(!lead.fieldContact&&!mate.fieldContact);
  }
  assert(queued);
  assert.deepEqual(g.players.map(c=>c.stops),[1,1]);
  assert(!lead.pit&&!mate.pit);
});

test('A lapped rival taking the flag in the pits stays on the limiter until pit exit',()=>{
  const g=new GrandPrix(track,event,10),car=g.ai[0],line=9*L;
  g.state='race';g.raceTime=810;g.chequered=true;
  g.ai=[car];g.players=[g.player,car];g.order=g.players.slice();
  Object.assign(g.player,{distance:line+800,completed:9});
  Object.assign(car,{distance:line-PIT_ENTRY,completed:8,speed:38,offset:4,pitLap:9});
  for(let i=0;i<30/STEP&&car.distance<line+PIT_EXIT;i++){
    g.tick(STEP);
    if(car.finishTime!==null)assert(car.speed<=PIT_LIMIT+.01);
  }
  assert.equal(car.stops,1);
  assert.equal(car.finishTime,car.lapStart);
  assert(car.distance>=line+PIT_EXIT);
  assert.equal(car.pit,null);
});

test('A cool-down lap cannot turn a same-lap HUD interval into a lap deficit',()=>{
  const g=race(),d=g.player,leader=g.ai[0];
  g.players=g.order=[leader,d];
  Object.assign(d,{completed:2,distance:2*L+50,speed:50});
  Object.assign(leader,{completed:3,distance:3*L+100,speed:50,finishTime:58});
  const row=timingRows(g)[1];
  assert.equal(row.interval,'+104.560');
  assert.equal(comparison(g).label,leader.id+'  '+row.interval);
  d.distance=3*L-50;
  assert.equal(comparison(g).label,leader.id+'  +1.000');
});

test('The mirrors keep a lapped finisher behind even when it drives past on cool-down',()=>{
  const g=race(),d=g.player,behind=g.ai[0];
  g.players=g.order=[d,behind];
  Object.assign(d,{completed:2,distance:2*L+50,speed:50});
  Object.assign(behind,{completed:2,distance:2*L+100,speed:50,finishTime:58});
  assert.equal(comparison(g,true).label,behind.id+'  −1.000');
  assert.equal(timingRows(g)[1].interval,'+1.000');
});

test('The interval to a finished car behind stops growing at its last transponder crossing',()=>{
  const g=race(),d=g.player,behind=g.ai[0];
  g.players=g.order=[d,behind];
  const gate=Math.floor(2*L/10)*10;
  for(const car of g.players){
    Object.assign(car,{completed:2,distance:gate,oldDistance:gate-1,speed:50});
    recordCrossing(car,car===d?56:57.25,.02,L);
  }
  Object.assign(behind,{distance:2*L+90,finishTime:57.37});
  d.distance=2*L+120;
  assert.equal(comparison(g,true).label,behind.id+'  −1.250');
  assert.equal(timingRows(g)[1].interval,'+1.250');
});

test('Single-frame stepping visits the sample immediately before a partial finish after buffer wrap',()=>{
  const g=race(),replay=new Replay();
  for(let i=0;i<=630;i++){g.raceTime=60+i/30;replay.record(g);}
  g.raceTime+=STEP;g.state='finished';replay.record(g);
  const previous=replay.at(replay.size-2).time-replay.at(0).time;
  assert.equal(replay.stepTime(replay.duration,-1),previous);
  assert.equal(replay.stepTime(previous,1),replay.duration);
  assert.equal(replay.stepTime(previous-STEP,1),previous);
  assert.equal(replay.stepTime(0,-1),0);
  assert.equal(replay.stepTime(replay.duration,1),replay.duration);
});
