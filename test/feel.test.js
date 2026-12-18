import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Circuit} from '../src/sim/circuit.ts';
import {formatTime} from '../src/sim/data.ts';
import {GrandPrix,setupCircuit,STEP} from '../src/sim/racing.ts';
import {recordCrossing,interval,qualifyingField} from '../src/sim/timing.ts';
import {surfaceAt} from '../src/sim/surface.ts';

const json=name=>JSON.parse(readFileSync(new URL('../src/tracks/'+name+'.json',import.meta.url)));
const events=json('calendar'),australia=events[0];
const melbourne=setupCircuit(new Circuit(json('01')),australia);
const race=options=>new GrandPrix(melbourne,australia,3,'race',2,options);

test('Timing rolls milliseconds through the minute and handles missing times',()=>{
  assert.equal(formatTime(59.9998),'1:00.000');
  assert.equal(formatTime(3599.9998),'1:00:00.000');
  assert.equal(formatTime(6312.107),'1:45:12.107');
  assert.equal(formatTime(-120.003),'−2:00.003');
  for(const time of [Infinity,null,undefined,NaN])assert.equal(formatTime(time),'—');
});

test('Race intervals follow interpolated crossing times under braking and across the timing line',()=>{
  const length=5278,behind={distance:5281,oldDistance:5279,speed:40};
  const ahead={distance:5283,oldDistance:5279,speed:80};
  recordCrossing(behind,6.1,.2);recordCrossing(ahead,5.35,.2);
  ahead.distance+=43;ahead.speed=7;
  assert(Math.abs(interval(behind,ahead,6.2,length)-.8)<1e-8);
  // No recorded gate is available on a standing start.
  assert.equal(interval({distance:-28,speed:20},{distance:-12,speed:20},0,length),.8);
  assert.equal(interval({distance:length-4,speed:20},{distance:12,speed:20},0,length),.8);
});

test('The selected difficulty and rain change qualifying pace, preserving the recorded spread',()=>{
  const field={AAA:80,BBB:82,CCC:null},dry=race({}),rain=race({weather:'rain'});
  const targets=(g,level)=>qualifyingField(g.track,g.referencePace,field,level,g.water);
  const easy=targets(dry,'rookie'),mid=targets(dry,'race'),expert=targets(dry,'expert');
  assert(easy.AAA>mid.AAA&&mid.AAA>expert.AAA);
  assert(targets(rain,'race').AAA>mid.AAA);
  assert(Math.abs(mid.BBB/mid.AAA-82/80)<1e-10);assert(!('CCC' in mid));
  assert.equal(qualifyingField(dry.track,dry.referencePace,{},'race',0),null);
});

test('Paved city verges, painted aprons, grass and gravel have distinct contact surfaces',()=>{
  const street=setupCircuit(new Circuit(json('18')),events[17]);
  const straight={curvature:0,rightWall:22,leftWall:22};
  assert.equal(surfaceAt(street,straight,street.width+.45),'runoff');
  assert.equal(surfaceAt(melbourne,straight,melbourne.width+.45),'grass');
  assert.equal(surfaceAt(melbourne,straight,melbourne.width+3),'gravel');
  const bend={...straight,curvature:.013};
  assert.equal(surfaceAt(melbourne,bend,melbourne.width+.45),'kerb');
  assert.equal(surfaceAt(melbourne,bend,melbourne.width+1.15),'runoff');
  assert.equal(surfaceAt(melbourne,{...bend,pitApron:true},melbourne.width+3),'runoff');
});

test('The field has several tyre strategies and a close rival opens its wing only in dry conditions',()=>{
  const g=new GrandPrix(melbourne,australia,australia.laps);
  assert(new Set(g.ai.map(car=>car.tyre)).size>=2);
  assert(new Set(g.ai.map(car=>car.pitLap)).size>=3);
  for(const weather of ['dry','rain']){
    const session=race({weather}),c=session.ai[0],ahead=session.ai[1];
    const [start,end]=melbourne.zones[0];
    const distance=melbourne.length+(start+end)/2;
    for(const [i,car] of [c,ahead].entries())Object.assign(car,{distance:distance+i*20,speed:62,completed:1,offset:0,longitudinalG:0});
    session.decide();assert.equal(c.eligible,weather==='dry');
    if(weather==='rain')assert.equal(c.drs,false);
    else assert(c.drs);
  }
});

test('Braking from 337 km/h takes longer on a full tank and stays near the Monza reference',()=>{
  const monza=setupCircuit(new Circuit(json('16')),events[15]);
  const times=[3,events[15].laps].map(laps=>{
    const d=new GrandPrix(monza,events[15],laps).player;
    Object.assign(d,{speed:337/3.6,distance:300,offset:0});d.tyres.temp.fill(95);d.updateGear();
    let peak=0;
    for(let i=0;i<600&&d.speed>89/3.6;i++){d.step(STEP,{brake:1});peak=Math.max(peak,-d.longitudinalG);}
    assert(d.distance-300>120&&d.distance-300<150);
    assert(peak>4.4&&peak<5.8);
    return d.elapsed;
  });
  assert(times[0]>2.33&&times[1]>times[0]&&times[1]<2.94);
});
