import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {GrandPrix,FlyingLap,setupCircuit,STEP} from '../src/racing.ts';
import {captureGame,restoreGame} from '../src/checkpoint.ts';
import {recordCrossing,recordSectors,interval,bestLap,targetAt,qualifyingBest,qualifyingField} from '../src/timing.ts';
import {comparison,raceNotice} from '../src/hud.ts';
import {maxComparison,finishExplanation} from '../src/engineer.ts';
import {readings} from '../src/instruments.ts';
import {reviewTrace} from '../src/lap-review.ts';
import {Replay} from '../src/replay.ts';
import {timingRows} from '../src/race-timing.ts';
import {control} from './driver.js';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const event=json('calendar')[0],track=setupCircuit(new Circuit(json('01')),event);
const create=()=>new GrandPrix(track,event,3,'race',2);

test('The Verstappen delta uses the actual 2025 qualifying time, including circuits built from practice laps',()=>{
  const times=json('qualifying');
  for(const race of json('calendar')){
    const raw=times[race.round-1];
    assert.match(maxComparison(raw,raw.VER+1.234),/\+1\.234 s/);
    assert.match(maxComparison(raw,raw.VER-.45),/−0\.450 s/);
    assert.match(maxComparison(raw,raw.VER-.0001),/Equal/);
    assert.doesNotMatch(maxComparison(raw,Infinity),/Your lap|Infinity/);
  }
  assert.match(maxComparison(times[21],94.105),/1:48\.257/);
  assert.equal(maxComparison({},92),'');
});

test('A pass between AI decisions reaches the wheel, replay and timing on that same step',()=>{
  const g=create(),d=g.player,r=g.ai[0];
  g.players=[r,d];g.ai=[r];g.order=g.players.slice();
  g.state='race';g.raceTime=10;g.tactics=.08;
  Object.assign(d,{distance:100,offset:-2,speed:60});
  Object.assign(r,{distance:100.1,offset:2,speed:30});
  g.tick(STEP);
  assert(g.tactics>0&&d.distance>r.distance);
  assert.equal(g.order[0],d);
  assert.equal(timingRows(g)[0].car,d);
  assert.equal(comparison(g).label,'Race leader');
  assert.equal(readings(d,g,0)[4],'P1  L1');
  const replay=new Replay();replay.record(g);assert.equal(replay.at(0).position,1);
  const saved=structuredClone(captureGame(g));
  saved.order.reverse();
  restoreGame(g,saved);
  assert.equal(g.order[0],d,'an older save cannot restore a stale position');
});

test('A clean P2 stays P2, while a five-second penalty explains P2 to P14 in a close field',()=>{
  const g=create(),d=g.player,L=track.length;
  g.state='finished';g.chequered=true;
  for(const [i,car] of g.ai.entries()){
    Object.assign(car,{distance:3*L+600-i*10,completed:3,finishTime:i===0?259:260+i*.4});
  }
  Object.assign(d,{distance:3*L+.01,completed:3,finishTime:260});
  g.settle();
  assert.equal(g.order[1],d);
  assert.equal(finishExplanation(g,2),'');
  d.penalties=5;g.warnings=4;
  assert.equal(raceNotice(g),'Penalty +5s');
  g.settle();
  assert.equal(g.order[13],d);
  assert.equal(timingRows(g)[13].car,d);
  assert.match(finishExplanation(g,14),/P2 at the line · Track limits \+5 s · Classified P14/);
  g.ai[13].finishTime=265;g.ai[13].distance=4*L;
  assert.equal(g.classification()[13].id,d.id,'cool-down distance cannot break a timing tie');
});

test('The qualifying target agrees on the wheel, in the splits and in replay telemetry in all weather',()=>{
  for(const weather of ['dry','damp','rain','clearing']){
    const g=new FlyingLap(track,event,{weather}),r=new Replay();
    const targets=qualifyingField(track,g.referencePace,{VER:80,NOR:80.125},'race',g.water);
    g.targetTime=targets.NOR;
    assert.equal(targetAt(g,0),0);
    assert.equal(targetAt(g,track.length),targets.NOR);
    let last=0;
    for(let s=10;s<track.length;s+=10){
      const t=targetAt(g,s);
      assert(t>last&&Number.isFinite(t));last=t;
    }
    r.record(g);
    while(g.state!=='finished'&&g.raceTime<200){
      g.tick(STEP,control(g));r.record(g);
    }
    assert.equal(g.invalid,'',weather);
    const delta=g.player.lapTimes[0]-targets.NOR;
    assert(g.sectorDelta.every(Number.isFinite));
    assert(Math.abs(g.sectorDelta.reduce((a,b)=>a+b,0)-delta)<1e-7);
    assert.equal(comparison(g).label,'P1  '+(delta<0?'−':'+')+Math.abs(delta).toFixed(3));
    assert.equal(readings(g.player,g,0)[4],'P1 '+(delta<0?'−':'+')+Math.abs(delta).toFixed(2));
    const trace=reviewTrace(g,r);
    assert(trace.points.every(p=>p.reference>0&&p.reference<405));
  }
});

test('The best valid qualifying attempt survives a slower lap, a deletion and a save',()=>{
  const g=new FlyingLap(track,event);
  assert.equal(qualifyingBest(g),null);
  g.previousBest=89.1;
  g.player.lapTimes=[90];
  assert.equal(qualifyingBest(g),89.1);
  g.player.lapTimes=[88.75];
  assert.equal(qualifyingBest(g),88.75);
  g.invalid='Track limits';
  const next=new FlyingLap(track,event);
  restoreGame(next,structuredClone(captureGame(g)));
  assert.equal(qualifyingBest(next),89.1);
});

test('A gap of most of a lap is measured at a shared timing loop, even under braking',()=>{
  const g=create(),d=g.player,r=g.ai[0],L=track.length;
  g.players=[d,r];g.state='race';g.raceTime=80;
  Object.assign(d,{distance:1220,oldDistance:1215,speed:41});
  recordCrossing(d,80,.1,L);
  for(let x=1200;x<=L+1000;x+=10){
    Object.assign(r,{distance:x,oldDistance:x-10,speed:80});
    recordCrossing(r,12+(x-1220)/80,.125,L);
  }
  assert.equal(interval(d,r,80,L),68);r.speed=15;
  const rows=timingRows(g);
  assert.equal(rows[1].gap,'+68.000');assert.equal(rows[1].interval,'+68.000');
  assert.equal(interval(d,r,90,L),78,'a stopped car keeps losing time');
  assert.equal(g.players[0],d,'viewing timing does not reorder the cars');
});

test('Reversing over a sector beam cannot replace a split or advance a lap twice',()=>{
  const g=create(),d=g.player;
  const beam=(gate,time)=>{
    Object.assign(d,{distance:gate+2,oldDistance:gate-2});
    g.raceTime=time+.05;recordSectors(g,d,.1);
  };
  beam(track.sectors[0],30);beam(track.sectors[0],43);
  assert.equal(g.sector,2);assert.equal(g.splits[0],30);
  beam(track.sectors[1],65);beam(track.length,95);
  assert.deepEqual(g.splits,[30,35,30]);assert.equal(g.sector,1);
  assert.deepEqual(d.lapInfo[0].splits,[30,35,30]);
  d.completed=1;d.lapStart=95;beam(track.length,99);
  assert.equal(g.sectorTime,95);assert.equal(d.lapInfo.length,1);
});

test('Sector times and pit compounds survive a checkpoint and agree with the recorded laps',()=>{
  let g=create();
  for(let i=0;i<140/STEP&&g.player.completed===0;i++)g.tick(STEP,control(g));
  g.requestPit();
  for(let i=0;i<120/STEP&&g.sector!==3;i++)g.tick(STEP,control(g));
  const snapshot=structuredClone(captureGame(g));
  const next=create();restoreGame(next,snapshot);g=next;
  for(let i=0;i<280/STEP&&g.state!=='finished';i++)g.tick(STEP,control(g));
  assert.equal(g.state,'finished');g.settle();
  for(const car of g.players){
    assert.equal(car.lapInfo.length,car.lapTimes.length);
    car.lapInfo.forEach((lap,i)=>{
      assert.equal(lap.splits.length,3);
      assert(lap.splits.every(t=>t>0));
      assert(Math.abs(lap.splits.reduce((a,b)=>a+b)-car.lapTimes[i])<1e-6);
    });
  }
  const d=g.player;
  assert.deepEqual(d.lapInfo.map(l=>l.tyre),['MEDIUM','MEDIUM','HARD']);
  assert.deepEqual(d.lapInfo.map(l=>l.pit),[false,true,false]);
  const rows=timingRows(g);
  assert.equal(rows.find(r=>r.car===d).age,1);
  assert.equal(rows.filter(r=>r.fastest).length,1);
});

test('Cooling down cannot promote a lapped finisher and penalties count only at classification',()=>{
  const g=create(),d=g.player,a=g.ai[0],b=g.ai[1],L=track.length;
  g.state='race';g.players=[d,a,b];
  Object.assign(a,{distance:3*L+120,completed:3,finishTime:260,lapTimes:[88,85,87],penalties:5});
  Object.assign(b,{distance:3*L+150,completed:2,finishTime:261,lapTimes:[110,151]});
  Object.assign(d,{distance:3*L-30,completed:2,lapTimes:[90,81],lapInfo:[{cut:false},{cut:true}]});
  const rows=timingRows(g);
  assert.deepEqual(rows.map(r=>r.car.id),[a.id,d.id,b.id]);
  assert.equal(rows[2].gap,'+1 lap');
  assert.equal(bestLap(d),90);assert(rows[0].fastest);
  Object.assign(d,{distance:3*L,completed:3,finishTime:262});
  g.state='finished';d.lapTimes.push(91);
  const final=timingRows(g);
  assert.deepEqual(final.map(r=>r.car.id),[d.id,a.id,b.id]);
  assert.equal(final[1].gap,'+3.000');assert.equal(final[2].interval,'+1 lap');
});

test('The flag goes to cars crossing after the winner on the same tick, regardless of grid order',()=>{
  for(const reverse of [false,true])for(const gap of [.08,.32]){
    const g=create(),d=g.player,leader=g.ai[0],L=track.length;
    g.state='race';g.raceTime=270;
    Object.assign(d,{distance:2*L-gap,completed:1,offset:3,speed:50,lapStart:130,lapTimes:[130]});
    Object.assign(leader,{distance:3*L-.2,completed:2,offset:-3,speed:50,lapStart:180,lapTimes:[90,90]});
    if(reverse)g.players.reverse();
    g.tick(STEP);
    assert.equal(leader.completed,3);
    assert.equal(d.completed,2);
    assert.equal(d.lapStart>leader.finishTime,gap>.2);
    assert.equal(d.finishTime,gap>.2?d.lapStart:null);
    assert.equal(g.state,gap>.2?'finished':'race');
  }
});
