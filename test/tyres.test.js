import test from 'node:test';
import assert from 'node:assert/strict';
import {surfaceAt} from '../src/tyres.js';
import {KERB_WIDTH} from '../src/suspension.js';

const track=(round=1)=>({width:6,barrier:4,event:{round}});
const frame=over=>({curvature:0,pitApron:false,leftWall:10,rightWall:10,...over});

test('Surfaces beside the road follow kerbs, pit aprons, run-off and grass', ()=>{
  assert.equal(surfaceAt(track(),frame(),0),'track');
  assert.equal(surfaceAt(track(),frame(),-6),'track');
  // Outside of a left-hand bend (positive curvature) has a kerb on the right.
  assert.equal(surfaceAt(track(),frame({curvature:.01}),6+KERB_WIDTH/2),'kerb');
  assert.equal(surfaceAt(track(),frame({curvature:0}),6+KERB_WIDTH/2),'grass');
  assert.equal(surfaceAt(track(),frame({pitApron:true}),8),'runoff');
  assert.equal(surfaceAt(track(),frame({pitApron:true}),-8),'gravel');
  // Wide run-off becomes gravel only at the circuits that have gravel traps.
  assert.equal(surfaceAt(track(1),frame(),8),'gravel');
  assert.equal(surfaceAt(track(2),frame(),8),'runoff');
  // A barrier close to the road leaves only grass.
  assert.equal(surfaceAt(track(1),frame({leftWall:4.5,rightWall:4.5}),8),'grass');
});
