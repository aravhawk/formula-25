import type {GrandPrix} from './racing.ts';
import {clamp,mod} from './data.ts';
import {surfaceY,type Circuit,type RoadSample} from './circuit.ts';
import {cornerMargin} from './pace.ts';

// A driver crosses from one edge of the road to the other. Aim each
// chevron along that path, including banking and changes of elevation.
export function lineSpan(a:RoadSample,b:RoadSample){
  const x=b.x+b.nx*b.line-a.x-a.nx*a.line;
  const z=b.z+b.nz*b.line-a.z-a.nz*a.line;
  const y=surfaceY(b,b.line)-surfaceY(a,a.line);
  const run=Math.hypot(x,z);
  return {yaw:Math.atan2(x,-z),pitch:Math.atan2(y,run),length:Math.hypot(y,run)};
}

// A tow costs cornering grip but helps on the straight. Apply the lost
// margin only where the driver has to brake or turn.
export function guideSpeed(game:GrandPrix,station:number){
  const v=game.pace(station),margin=cornerMargin(game.player);
  if(margin>=.999)return v;
  const lateral=v*v*game.track.curvatureAt(station);
  const braking=Math.max(0,(v*v-game.pace(station+10)**2)/20);
  const load=clamp(Math.hypot(lateral,braking)/17,0,1);
  return v*(1-(1-margin)*load);
}

export const lineColour=(margin:number)=>margin<-2?'#ff553b':margin<5?'#ffc445':'#64e4a5';

// Pick a single approach to each major braking zone from the recorded
// speed trace. Chicanes and small GPS corrections would otherwise put
// boards on both sides of the road, sometimes after the actual corner.
export function distanceBoards(track:Circuit){
  const {telemetrySpeed:v,step,length:L}=track;
  if(!v)return [];
  const approaches=[];
  for(let i=0;i<v.length;i++){
    if(v[i]>=v[mod(i-1,v.length)]||v[i]>v[(i+1)%v.length])continue;
    let top=0,minimum=true;
    for(let j=1;j*step<=230;j++){
      const before=v[mod(i-j,v.length)];
      top=Math.max(top,before);
      if(j*step<95&&(before<v[i]||v[(i+j)%v.length]<v[i])){minimum=false;break;}
    }
    if(!minimum||top<175||top-v[i]<55)continue;
    const apex=i*step;
    let bend=0,entry=apex-clamp(27+v[i]*.15,36,66);
    for(let s=apex-140;s<=apex+8;s+=5){
      const turn=track.at(s+14).yaw-track.at(s-14).yaw;
      const angle=Math.atan2(Math.sin(turn),Math.cos(turn));
      // The lowest speed can be at the second apex. Place the signs on
      // the outside of the initial turn, including Monza's first chicane.
      if(Math.abs(angle)>.42){entry=Math.min(entry,s-8);bend=angle;break;}
      if(s<apex-78)continue;
      if(Math.abs(angle)>Math.abs(bend))bend=angle;
    }
    if(Math.abs(bend)<.08)continue;
    approaches.push({entry,side:-Math.sign(bend),loss:top-v[i],count:top>310&&v[i]<180?4:top>230?3:2});
  }
  const placed:number[]=[],boards=[];
  for(const {entry,side,count} of approaches.sort((a,b)=>b.loss-a.loss)){
    if(placed.some(s=>Math.abs(mod(s-entry+L/2,L)-L/2)<235))continue;
    placed.push(entry);
    for(let m=50;m<=count*50;m+=50)boards.push({at:mod(entry-m,L),side,metres:m});
  }
  return boards.sort((a,b)=>a.at-b.at);
}

// Each side gets the strongest warning. Wrap the gap for cars a lap apart.
export function proximity(game:GrandPrix){
  const d=game.player,L=game.track.length;
  if(game.state!=='race'||d.pit)return [0,0];
  // The live heading follows travel. Project onto the chassis axes for the driver's arrows.
  const slip=d.bodyYaw??0,yaw=(d.heading??0)+slip,cs=Math.cos(yaw),sn=Math.sin(yaw);
  const forward=(d.reverse?-d.speed:d.speed)*Math.cos(slip);
  let left=0,right=0;
  for(const car of game.ai){
    if(car.pit)continue;
    const delta=car.distance-d.distance,along=delta-Math.round(delta/L)*L;
    if(Math.abs(along)>13)continue; // Diagonal of the 12 m by 5 m warning zone.
    const across=car.offset-d.offset;
    const gap=along*cs+across*sn,side=across*cs-along*sn;
    if(Math.abs(side)<1||Math.abs(side)>5||gap>5.5)continue;
    const closing=car.speed*cs+(car.laneVelocity||0)*sn-forward;
    const level=gap>=-5.5?2:gap>=-12&&closing>1?1:0;
    if(side<0)left=Math.max(left,level);
    else right=Math.max(right,level);
  }
  return [left,right];
}

// The pace profile already accounts for grip, grade and braking distance.
// Search for the first significant reduction, then follow it to the apex.
export function brakingCue(game:GrandPrix){
  const d=game.player,v=d.speed;
  if(game.state!=='race'||d.reverse||d.pit||v<18||game.practice)return null;
  const lead=v*.32;
  let target=v,start=null;
  for(let metres=0;metres<=v*3.5;metres+=5){
    const limit=guideSpeed(game,d.distance+metres);
    if(start===null){
      if(limit>=v-1)continue;
      if(metres>lead+55)return null;
      start=metres;
    }
    if(limit>target+1)break;
    target=Math.min(target,limit);
  }
  if(start===null||v-target<4)return null;
  return {distance:Math.max(0,Math.ceil((start-lead)/5)*5),kmh:Math.round(target*3.6)};
}
