// Opt-in, real 120 Hz race simulations. No browser or save slot required.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseArgs} from 'node:util';
import {Circuit} from '../src/circuit.ts';
import {GrandPrix,setupCircuit,STEP} from '../src/racing.ts';
import {conditions} from '../src/setup.ts';
import {DRIVER,formatTime} from '../src/data.ts';
import {control} from '../test/driver.js';

const {values,positionals}=parseArgs({allowPositionals:true,options:{
  weather:{type:'string',default:'dry'},laps:{type:'string'},passive:{type:'boolean'}
}});
const {weather}=values;
const json=name=>JSON.parse(readFileSync(new URL('../public/season/'+name+'.json',import.meta.url)));
const calendar=json('calendar');
const events=positionals.length?positionals.map(n=>calendar[Number(n)-1]):calendar;
assert(events.every(Boolean),'Pass round numbers between 1 and 24');
assert(Object.hasOwn(conditions,weather),'Choose dry, damp, rain or clearing');
const length=Number(values.laps);
if(values.laps!=null)assert(Number.isInteger(length)&&length>0&&events.every(e=>length<=e.laps),'Invalid race distance');

let total=0;
for(const event of events){
  const track=setupCircuit(new Circuit(json(String(event.round).padStart(2,'0'))),event);
  const grid=event.grid.findIndex(car=>car.id===DRIVER.code);
  const race=new GrandPrix(track,event,length||event.laps,'race',grid,{weather});
  const {player,players,laps}=race;
  const first=Math.floor(laps*(weather==='clearing'?.39:.42)),second=Math.floor(laps*.70);
  let vmax=0,drs=0,pitContact=0;
  for(let i=0;i<300*laps/STEP&&race.state!=='finished';i++){
    if(!player.requested&&!player.pit&&player.completed<laps-1&&player.distance>0){
      const box=player.stops===0&&player.completed>=first&&player.distance%track.length>=track.length-1200;
      if(box||event.round===8&&player.stops===1&&player.completed>=second)race.requestPit();
    }
    const input=control(race);
    if(!values.passive){
      input.drs=true;
      input.boost=player.speed>40&&player.speed<82&&Math.abs(player.lateralG)<3.4;
    }
    race.tick(STEP,input);
    if(player.drs)drs+=STEP;
    if(player.pit&&(player.fieldContact||player.railContact))pitContact+=STEP;
    vmax=Math.max(vmax,player.speed);
  }
  assert.equal(race.state,'finished',event.city+' timed out');
  const atLine=race.order.indexOf(player)+1;
  race.settle();
  const raw=players.slice().sort((a,b)=>b.completed-a.completed||a.finishTime-b.finishTime||a.slot-b.slot);
  assert.equal(raw.indexOf(player)+1,atLine,event.city+' changed finishing position after the flag');
  const results=race.classification();
  assert.deepEqual(race.order.map(c=>c.id),results.map(r=>r.id));
  if(!results.some(r=>r.penalty))assert.deepEqual(race.order,raw);
  let completed=0;
  for(const car of players){
    const name=event.city+' '+car.id;
    assert(Number.isFinite(car.finishTime),name+' missed the flag');
    assert.equal(car.completed,car.lapTimes.length,name);
    for(const [lap,time] of car.lapTimes.entries()){
      const {splits}=car.lapInfo[lap];
      assert(splits.length===3&&splits.every(t=>t>0),name+' missing split on lap '+(lap+1));
      assert(Math.abs(splits.reduce((a,b)=>a+b)-time)<1e-6,name+' sector mismatch on lap '+(lap+1));
    }
    completed+=car.completed;
  }
  assert.equal(players.length,20);
  assert.equal(Math.max(...players.map(c=>c.completed)),laps);
  total+=completed;
  console.log(event.round,event.city,'P'+atLine+' at flag','P'+(race.order.indexOf(player)+1)+' classified',formatTime(player.finishTime),
    Math.round(3.6*vmax)+' km/h',player.stops+(player.stops===1?' stop':' stops'),Math.round(drs)+' s DRS',
    player.contacts+' barrier hits',pitContact.toFixed(3)+' s pit contact',completed+' laps checked');
}
console.log(events.length+(events.length===1?' race, ':' races, ')+total+' laps verified');
