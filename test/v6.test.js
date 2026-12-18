import {V6} from '../src/v6.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';

const open={rpm:12000,gear:6,load:1,electric:0,rate:1,cut:false};
const rms=a=>Math.sqrt(a.reduce((sum,v)=>sum+v*v,0)/a.length);
function amplitude(block,hz,rate){
  let r=0,i=0;
  for(const [k,v] of block.entries()){
    const phase=2*Math.PI*hz*k/rate;
    r+=v*Math.cos(phase);i+=v*Math.sin(phase);
  }
  return Math.hypot(r,i)*2/block.length;
}

test('The worklet maintains six firing events per four-stroke cycle at different sample and replay rates',()=>{
  for(const rate of [44100,48000,96000])for(const speed of [.5,1]){
    const motor=new V6(rate),block=new Float32Array(rate);
    motor.set({...open,rate:speed});motor.render(block);motor.render(block);
    assert(block.every(v=>Number.isFinite(v)&&Math.abs(v)<=1));
    const firing=open.rpm/120*6*speed;
    assert(amplitude(block,firing,rate)>.23);
    assert(amplitude(block,firing+13,rate)<.01);
    assert(Math.abs(block.reduce((sum,n)=>sum+n,0)/block.length)<.005);
  }
});

test('Shifts unload the exhaust, lifts vent the turbo, silence resets all tails',()=>{
  const motor=new V6(48000),block=new Float32Array(48000);
  motor.set(open);motor.render(block);
  assert(motor.spool>.84);
  motor.set({...open,gear:7,cut:true});
  const cut=new Float32Array(1200);motor.render(cut);
  assert(rms(cut)<rms(block)*.42);
  motor.set({...open,gear:6,load:0,electric:-1});
  assert.equal(motor.blip,1);assert(motor.gate>.8);
  motor.render(block);assert(motor.electric<-.99);
  motor.set(null);motor.render(block);assert.equal(rms(block),0);
});

test('Dividing a signal into render quanta does not change a single sample',()=>{
  const a=new V6(48000),b=new V6(48000);
  const x=new Float32Array(8192),y=new Float32Array(8192);
  a.set(open);b.set(open);a.render(x);
  for(let i=0;i<y.length;i+=128)b.render(y.subarray(i,i+128));
  assert.deepEqual(x,y);
});
