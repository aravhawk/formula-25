import type {Circuit,RoadSample} from './circuit.ts';
import type {Drive} from './physics.ts';
import {clamp,mod} from './data.ts';
import {laneWater} from './weather.ts';

// Shared by tyre forces, suspension and the two track renderers.
export const KERB_WIDTH=.67,APRON_WIDTH=1.65;
export const hasKerb=(curvature:number,side:number)=>curvature*side>.0018||curvature*side<-.006;
export const gravelRounds=new Set([1,3,7,9,11,13,15,16]);
export const PORTAL_IN=.397,PORTAL_OUT=.505;
// Carry a film of water through the portals. Deeper under the roof the
// racing line is relatively dry even when the exposed circuit is soaked.
export function shelter(track:Circuit,distance:number){
  if(track?.event?.round!==8)return 0;
  const L=track.length,s=mod(distance,L);
  const t=clamp(Math.min(s-PORTAL_IN*L,PORTAL_OUT*L-s)/16,0,1);
  return t*t*(3-2*t);
}
export function surfaceWater(track:Circuit,distance:number,water:number){
  return water?water*(1-.84*shelter(track,distance)):0;
}

// The tyre wake widens and breaks up behind a moving car. Reduce its
// contribution on the drying line and inside the tunnel. Use this for
// the mist hitting the visor and the corresponding change in sound.
export interface SpraySource { distance:number; offset:number; speed:number; pit?:unknown }
export interface SprayScene {
  track:Circuit;
  water:number;
  dryLine?:number;
  ai:SpraySource[];
}
export function thrownWater(game:SprayScene,car:SpraySource){
  const water=surfaceWater(game.track,car.distance,game.water);
  if(!water||!game.dryLine||car.pit)return water;
  const line=game.track.at(car.distance).line;
  return laneWater(water,game.dryLine,car.offset-line);
}
export function sprayLoad(game:SprayScene,driver:Drive){
  if(!game.water||driver.pit||driver.reverse)return 0;
  let dry=1;
  for(const car of game.ai){
    if(car.speed<=10||car.pit)continue;
    const gap=mod(car.distance-driver.distance,game.track.length);
    if(gap<2||gap>=55)continue;
    const lateral=Math.abs(car.offset-driver.offset)/(1.9+.105*gap);
    if(lateral>=1)continue;
    const speed=clamp((car.speed-10)/50,0,1);
    dry*=1-thrownWater(game,car)*(1-lateral*lateral)*(1-gap/55)**2*speed;
  }
  return 1-dry;
}

// A single repeatable height field for the road shader and tyre contact
// patches. Sample at three wavelengths to break up the outlines of pools.
export const FIELD_SIZE=64;
export const waterField=new Uint8Array(FIELD_SIZE*FIELD_SIZE);
let seed=1953;
for(let i=0;i<waterField.length;i++){
  seed=(Math.imul(seed,1664525)+1013904223)>>>0;
  waterField[i]=seed>>>24;
}
function sample(x:number,z:number,frequency:number){
  // Linear texture filtering uses texel centres at half-integer coordinates.
  const u=x*frequency*FIELD_SIZE-.5,v=z*frequency*FIELD_SIZE-.5;
  const a=Math.floor(u),b=Math.floor(v),tx=u-a,tz=v-b,mask=FIELD_SIZE-1;
  const i=a&mask,j=(a+1)&mask,k=(b&mask)*FIELD_SIZE,l=((b+1)&mask)*FIELD_SIZE;
  return ((waterField[k+i]*(1-tx)+waterField[k+j]*tx)*(1-tz)+
    (waterField[l+i]*(1-tx)+waterField[l+j]*tx)*tz)/255;
}
export function waterFilm(x:number,z:number,water:number){
  if(!water)return 0;
  const level=.55*sample(x,z,.0047)+.31*sample(x,z,.016)+.14*sample(x,z,.0625);
  const t=clamp((level-(.58-.20*water))/.096,0,1);
  // As the rain intensifies a larger fraction of tarmac holds water.
  // Centre the excursions around the weather preset's mean film depth.
  return Math.min(1,water*(1+.27*(t*t*(3-2*t)-(.12+.60*water))));
}
export type SurfaceType=ReturnType<typeof surfaceAt>;
export function surfaceAt(track:Circuit,frame:RoadSample,offset:number){
  const edge=Math.abs(offset)-track.width,side=Math.sign(offset);
  if(edge<=0)return track.pack.surface;
  if(side>0&&frame.pitApron)return 'runoff';
  const bend=frame.curvature*side,profile=track.pack.kerb;
  if(bend>profile.inside||bend< -profile.outside){
    if(edge<=profile.width)return 'kerb';
    if(edge<=APRON_WIDTH)return 'runoff';
  }
  if(track.urban)return 'runoff';
  if((side>0?frame.rightWall:frame.leftWall)>track.barrier+1.1&&edge>APRON_WIDTH)
    return track.pack.runoff==='gravel'?'gravel':'runoff';
  return 'grass';
}
