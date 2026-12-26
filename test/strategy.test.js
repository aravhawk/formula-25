import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/circuit.ts';
import {GrandPrix,setupCircuit,STEP} from '../src/racing.ts';
import {engineerCall,pitAdvice,pitWindow,stopsRequired} from '../src/strategy.ts';
import {pitStep,PIT_ENTRY} from '../src/pit-lane.ts';
import {captureGame,restoreGame} from '../src/checkpoint.ts';

const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const events=json('calendar');
function race(round=1,tyre='MEDIUM',laps,weather='dry'){
  const event=events[round-1],t=setupCircuit(new Circuit(json(String(round).padStart(2,'0'))),event);
  const game=new GrandPrix(t,event,laps||event.laps,'race',0,{tyre,weather});
  game.state='race';game.clock=game.raceTime=50;return game;
}

test('A medium start has an earlier pit window than a hard start. Measured tyre wear brings it forward',()=>{
  const g=race(),hard=race(1,'HARD'),d=g.player;
  const plan=pitWindow(g);
  assert(plan.first>12&&plan.last<30&&plan.required===1);
  assert(pitWindow(hard).first>plan.last);
  assert.equal(pitWindow(race(1,'MEDIUM',3)),null);
  d.distance=g.track.length*9.5;d.completed=9;d.tyres.wear[0]=.49;
  const revised=pitWindow(g);
  assert(revised.last<plan.first&&revised.first>=10);
  assert.equal(pitWindow(race(1,'INTER',1,'clearing')),null);
});

test('The engineer waits for a clear radio, announces the window once and never commits the player to a stop',()=>{
  const g=race(),d=g.player;
  d.distance=g.track.length*22.2;d.completed=22;d.tyres.wear.fill(.52);
  g.say('Sector',4);
  engineerCall(g);assert.equal(g.message,'Sector');
  g.clock+=5;g.flag='yellow';engineerCall(g);assert.equal(g.message,'Sector');
  g.flag='';engineerCall(g);assert.match(g.message,/Pit window/);
  assert(!d.requested);
  const resume=race();restoreGame(resume,structuredClone(captureGame(g)));
  resume.clock+=18;resume.message='';engineerCall(resume);assert.equal(resume.message,'');
  resume.player.damage=.47;resume.clock+=3;engineerCall(resume);
  assert.match(resume.message,/repairs/);assert(!resume.player.requested);
});

test('A missed pit entry moves repair advice to the next usable lap',()=>{
  const g=race(1,'MEDIUM',3),d=g.player,L=g.track.length;
  Object.assign(d,{distance:L-100,speed:55,damage:.45});
  assert.equal(pitWindow(g).first,2);
  engineerCall(g);assert.equal(g.message,'');
  d.distance=L+100;d.completed=1;g.clock+=2;
  engineerCall(g);assert.match(g.message,/repairs/);
  d.distance=2*L-100;assert.equal(pitAdvice(g),'');
});

test('The leader taking the flag ends pit windows for lapped drivers',()=>{
  const g=race(1,'MEDIUM',3),d=g.player,L=g.track.length;
  Object.assign(d,{distance:1.45*L,completed:1,damage:.45});
  assert.equal(pitWindow(g).first,2);
  g.chequered=true;
  assert.equal(pitAdvice(g),'');
  engineerCall(g);assert.equal(g.message,'');
  d.distance=2*L-100;g.requestPit();
  assert.equal(pitAdvice(g),'');
});

test('The same compound and Monaco rules drive the pit notice and time penalties',()=>{
  const g=race(8),d=g.player;
  assert.equal(stopsRequired(g,d),2);d.used.add('HARD');d.stops++;
  assert.equal(stopsRequired(g,d),1);d.stops++;assert.equal(stopsRequired(g,d),0);
  d.used.delete('HARD');assert.equal(stopsRequired(g,d),1);
  const row=()=>g.classification().find(r=>r.id===d.id);
  assert.equal(row().penalty,30);d.used.add('INTER');
  assert.equal(stopsRequired(g,d),0);assert.equal(row().penalty,0);
  const sprint=race(8);sprint.event={...sprint.event,sprint:true};
  assert.equal(stopsRequired(sprint,sprint.player),0);
});

test('A late pit call at full speed stays on track and can be cancelled or carried to the next lap',()=>{
  const g=race(),d=g.player,L=g.track.length;
  Object.assign(d,{distance:L-PIT_ENTRY,speed:83});g.requestPit();
  assert(d.requested);assert.match(pitAdvice(g),/next lap/);
  assert(!pitStep(g,d,STEP));
  d.speed=25;assert(!pitStep(g,d,STEP));
  g.requestPit();assert(!d.requested);
  d.distance=L-220;g.requestPit();assert(d.requested);assert(!pitStep(g,d,STEP));
  Object.assign(d,{distance:2*L-PIT_ENTRY,completed:1});
  assert(pitStep(g,d,STEP));assert(d.pit);
  const short=race(1,'MEDIUM',1);
  Object.assign(short.player,{speed:90,distance:L-240});
  short.requestPit();assert(!short.player.requested);assert.match(short.message,/Too late/);
});

test('The pit crew takes care of downshifts and hands back first gear even in manual mode',()=>{
  const g=race(),d=g.player;
  Object.assign(d,{distance:g.track.length-PIT_ENTRY,speed:41,gear:6,manual:true,requested:true});
  let service=false;
  for(let i=0;i<45/STEP;i++){
    if(!pitStep(g,d,STEP))break;
    if(d.pit?.hold){service=true;assert.equal(d.gear,1);}
  }
  assert(service&&d.manual&&d.stops===1&&!d.pit);
  assert.equal(d.gear,1);assert(d.stintStart>g.track.length-190);
  assert(d.shift(1));assert.equal(d.gear,2);
});
