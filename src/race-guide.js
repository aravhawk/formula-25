import {mod} from './data.js';

// Each side gets the strongest warning. Wrap the gap for cars a lap apart.
export function proximity(game){
  const d=game.player,L=game.track.length;
  let left=0,right=0;
  if(game.state==='race'&&!d.pit)for(const car of game.ai){
    if(car.pit)continue;
    const gap=mod(car.distance-d.distance+L/2,L)-L/2;
    const side=car.offset-d.offset;
    if(Math.abs(side)<1||Math.abs(side)>5||gap>5.5)continue;
    const level=gap>=-5.5?2:gap>=-12&&car.speed>d.speed+1?1:0;
    if(side<0)left=Math.max(left,level);
    else right=Math.max(right,level);
  }
  return [left,right];
}

// The pace profile already accounts for grip, grade and braking distance.
// Search for the first significant reduction, then follow it to the apex.
export function brakingCue(game){
  const d=game.player,v=d.speed;
  if(game.state!=='race'||d.reverse||d.pit||v<18||game.practice)return null;
  const lead=v*.32;
  let target=v,start=null;
  for(let metres=0;metres<=v*3.5;metres+=5){
    const limit=game.pace(d.distance+metres);
    if(start===null){
      if(limit>=v-1)continue;
      if(metres>lead+55)return null;
      start=metres;
    }
    if(limit>target+1)break;
    target=Math.min(target,limit);
  }
  if(v-target<4)return null;
  return {distance:Math.max(0,Math.ceil((start-lead)/5)*5),kmh:Math.round(target*3.6)};
}
