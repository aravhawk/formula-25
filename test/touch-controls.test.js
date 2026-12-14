import test from 'node:test';
import assert from 'node:assert/strict';
import {TouchControls,pedalPressure,thumbSteer} from '../src/touch-controls.js';

test('Thumb steering passes through centre with a dead zone and finer adjustment around straight ahead',()=>{
  for(const x of [104,110,116])assert(Math.abs(thumbSteer(x,10,200))===0);
  assert.equal(thumbSteer(-100,10,200),-1);assert.equal(thumbSteer(240,10,200),1);
  const sweep=Array.from({length:201},(_,i)=>thumbSteer(i,0,200));
  for(let i=1;i<sweep.length;i++){
    assert(sweep[i]>=sweep[i-1]);
    assert(Math.abs(sweep[i]+sweep[200-i])<1e-6);
  }
  assert(sweep[130]>0&&sweep[130]<.3);
});

test('A tap gives full pedal and a slide lifts it progressively even on short buttons',()=>{
  assert.equal(pedalPressure(200,200,50),1);
  assert.equal(pedalPressure(196,200,50),1);
  assert.equal(pedalPressure(164,200,50),.5);
  assert.equal(pedalPressure(112,200,50),0);
  assert.equal(pedalPressure(310,200,50),1);
  assert.equal(pedalPressure(146,200,100),.5);
});

test('Steering, clutch and pedal touches release independently, including capture loss and a pause',()=>{
  const element=drive=>({dataset:{drive},setPointerCapture(){},style:{setProperty(){}},
    classList:{toggle(){}},getBoundingClientRect:()=>({left:0,width:100,height:80})});
  const wheel=element(),buttons=['left','right','clutch','throttle','brake','mirrors'].map(element);
  const [left,right,clutch,gas,brake,mirrors]=buttons;
  left.parentElement=right.parentElement=wheel;
  const input=new TouchControls({querySelectorAll:()=>buttons,
    querySelector:selector=>buttons.find(b=>selector==='[data-drive='+b.dataset.drive+']')},
    (el,event,fn)=>{el[event]=fn;});
  const finger=(pointerId,clientX,clientY=100)=>({pointerId,clientX,clientY,preventDefault(){}});
  left.pointerdown(finger(1,8));gas.pointerdown(finger(2,0));clutch.pointerdown(finger(3,0));
  assert.equal(input.steer,-1);assert.equal(input.throttle,1);assert(input.buttons.has('clutch'));
  left.pointermove(finger(1,95));gas.pointermove(finger(2,0,56));clutch.pointerup(finger(3));
  assert.equal(input.steer,1);assert.equal(input.throttle,.5);assert(!input.buttons.has('clutch'));
  mirrors.pointerdown(finger(5,90));
  assert(input.buttons.has('mirrors'));assert.equal(input.throttle,.5);
  mirrors.lostpointercapture(finger(5));
  assert(!input.buttons.has('mirrors'));assert.equal(input.steer,1);
  brake.pointerdown(finger(4,0));gas.lostpointercapture(finger(2));left.pointercancel(finger(1));
  assert.equal(input.throttle,0);assert.equal(input.brake,1);assert.equal(input.steer,0);
  input.clear();brake.pointermove(finger(4,0));gas.pointerup(finger(2));
  assert.equal(input.brake,0);assert.equal(input.active.size,0);
});
