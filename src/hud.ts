import type {GrandPrix} from './racing.ts';
import type {Session} from './session.ts';
import type {PlayerCar} from './field.ts';
import {element as $} from './dom.ts';
import {clamp,formatTime} from './data.ts';
import {compounds} from './setup.ts';
import {proximity,brakingCue} from './race-guide.ts';
import {lapDelta} from './time-trial.ts';
import {timedDistance,timedInterval} from './timing.ts';
import {PIT_LIMIT} from './pit-lane.ts';
import {stopsRequired,STOP_PENALTY} from './strategy.ts';
import {flagMessage} from './race-control.ts';
import {launchPending,startPrompt} from './launch.ts';

const text=(id:string,value:string)=>{const el=$(id);if(el.textContent!==value)el.textContent=value;};
const bar=(id:string,value:number)=>{
  const el:HTMLElement & {percent?:number}=$(id),n=Math.round(100*clamp(value,0,1));
  if(el.percent!==n){el.percent=n;el.style.transform='scaleX('+n/100+')';}
};
export const signedTime=(value:number)=>(value>=0?'+':'−')+Math.abs(value).toFixed(3);

export function raceNotice(g:GrandPrix){
  if(g.qualifying)return '';
  const d=g.player,required=stopsRequired(g,d);
  const penalty=d.penalties?'+'+d.penalties+'s':'';
  if(!required)return penalty?'Penalty '+penalty:'';
  const rule=g.event.round===8&&d.stops<2?required+' stop'+(required===1?'':'s')+' due':'Change tyre type';
  return (penalty?penalty+' · ':'')+rule+(d.completed>=g.laps-required?' or +'+STOP_PENALTY+'s':'');
}

export function comparison(g:GrandPrix,mirrors=false){
  const d=g.player;
  if(g.practice)return {label:'Solo practice'};
  if(g.invalid)return {label:'Lap invalid',tone:'loss'};
  if(g.trial){
    if(!g.ghost)return {label:'Set a clean lap'};
    const delta=lapDelta(g,d.distance)!;
    return {label:'PB  '+signedTime(delta),tone:delta<=0?'gain':'loss'};
  }
  if(g.qualifying){
    if(!g.targetTime)return {label:'Flying lap'};
    if(g.raceTime<3)return {label:'Target  '+formatTime(g.targetTime)};
    const delta=lapDelta(g,d.distance)!;
    return {label:'P1  '+signedTime(delta),tone:delta<=0?'gain':'loss'};
  }
  if(g.state==='grid')return {label:'Starting grid'};
  const other=g.order[g.order.indexOf(d)+(mirrors?1:-1)];
  if(!other)return {label:mirrors?'Last car':'Race leader'};
  const ahead=mirrors?d:other,behind=mirrors?other:d,L=g.track.length;
  const gap=timedDistance(ahead,L)-timedDistance(behind,L);
  if(gap<0)return {label:'Overtaking'};
  const laps=Math.floor(gap/L);
  const value=laps>0?laps+' LAP'+(laps>1?'S':''):timedInterval(behind,ahead,g.raceTime,L).toFixed(3);
  return {label:other.id+(mirrors?'  −':'  +')+value};
}

function clock(g:GrandPrix,mirrors?:boolean){
  const d=g.player;
  text('position',g.practice?'FP':g.trial?'TT':g.qualifying?'Q':'P'+(g.order.indexOf(d)+1));
  text('raceNotice',raceNotice(g));
  $('fieldSize').hidden=!!g.qualifying;
  text('driverCode',mirrors?'Behind':g.trial?'Time trial':g.practice?'Practice':g.qualifying?'Qualifying':'VER');
  text('lapNum',g.trial?'Flying lap':'Lap '+Math.min(g.laps,d.completed+1)+' / '+g.laps);
  text('lapTime',formatTime(g.state==='finished'?d.lapTimes.at(-1):Math.max(0,g.raceTime-d.lapStart)));
  text('sector','S'+g.sector);
  for(let i=0;i<3;i++){
    const block=$('sectorBars').children[i] as HTMLElement,delta=g.sectorDelta[i];
    const status=i===g.sector-1?'live':i>=g.sector?'':delta===null?'complete':delta<=0?'gain':'loss';
    if(block.dataset.state!==status)block.dataset.state=status;
  }
  const {label,tone=''}=comparison(g,mirrors);
  text('interval',label);
  if($('interval').dataset.tone!==tone)$('interval').dataset.tone=tone;
}

function status(g:GrandPrix,compact:boolean){
  const d=g.player;
  if(!compact){
    const tyre=$('tyres');
    if(tyre.dataset.key!==d.tyre){tyre.dataset.key=d.tyre;tyre.style.setProperty('--tyre',compounds[d.tyre].color);}
    text('tyres',d.tyre+' '+Math.round(100-d.wear*100)+'%');
    const temp=Math.round(d.tyres.temp.reduce((a,b)=>a+b,0)/4);
    text('condition',d.damage>.04?'Wing '+Math.round((1-d.damage)*100)+'%':temp+' °C');
  }
  const label=d.pit?(d.speed>PIT_LIMIT+.1?'Pit entry':d.pit.hold&&!d.pit.moving?'Pit stop':'Pit limiter'):d.reverse?'Reverse':d.requested?'Box · '+g.nextTyre:
    d.drs?'DRS open':g.drsReady?'DRS ready':g.drsIn?'DRS '+g.drsIn+' m':d.boost?'Deploy':d.harvestKW>12?'Regen':(d.brakeAssist??0)>.15?'Brake assist':d.manual?'Manual':'ERS';
  text('deploy',label);text('battery',Math.round(d.energy*100)+'%');
  bar('energy',d.energy);
  const state=d.drs||d.boost?'active':g.drsReady?'ready':d.pit||d.requested||(d.brakeAssist??0)>.15||d.energy<.1?'alert':'';
  if($('deploy').dataset.state!==state)$('deploy').dataset.state=state;
  $('touch').classList.toggle('drs-ready',!!g.drsReady);
  $('touch').classList.toggle('drs-open',!!d.drs);
  $('touch').classList.toggle('boost',!!d.boost);
  $('shifters').hidden=!d.manual||!!d.clutchHeld;
}

function signals(g:GrandPrix,countdown:number,button:string){
  const [left,right]=proximity(g),traffic=$('traffic');
  for(const [i,level] of [[0,left],[1,right]]){
    const light=traffic.children[i] as HTMLElement;
    if(light.dataset.level!==String(level))light.dataset.level=String(level);
  }
  const d=g.player,grid=g.state==='grid';
  $('startLights').hidden=!grid;
  if(grid)for(const [i,lamp] of Array.from($('startLights').children).entries())lamp.classList.toggle('on',i<g.lights);
  const flag=d.pit?'':g.flag||'';
  if($('radio').dataset.flag!==flag)$('radio').dataset.flag=flag;
  const clutch=launchPending(g);
  $('touch').classList.toggle('launch',clutch);
  text('radio',countdown?'Flying start  ·  '+Math.ceil(countdown):clutch?startPrompt(g,button):
    grid?'Hold throttle for lights out':!g.practice&&!g.launch&&g.raceTime<.85?'GO':
    d.pit?pitMessage(d):flag?flagMessage(g):g.clock<g.messageUntil?g.message:'');
}
function pitMessage(d:PlayerCar){
  const p=d.pit!;
  if(p.serviced)return p.moving?'Released  ·  '+p.hold.toFixed(2)+' s':'Hold for traffic';
  if(p.hold)return (d.damage>.05&&p.hold>2?'Front wing':p.compound+' tyres')+'  ·  '+p.hold.toFixed(1)+' s';
  return 'Pit box  ·  '+Math.max(0,Math.ceil(p.entry+p.stopAt-d.distance))+' m';
}
export function updateHud(session:Session,button:string){
  const g=session.game,compact=session.compact;
  clock(g,session.checking);status(g,compact);signals(g,session.countdown,button);
  if(session.display!=='wheel')g.track.drawMap($('raceMap'),g.player.distance,'#ff423b',g.ai,!g.water);
  $('race').classList.toggle('underway',g.raceTime>5&&!session.help&&!g.practice);
  const cue=!session.countdown&&session.line&&brakingCue(g),panel=$('brakeCue');
  if(panel.hidden===!!cue)panel.hidden=!cue;
  if(cue){
    const action=cue.distance?cue.distance+' m':'Brake',target=cue.kmh+' km/h';
    if(panel.firstElementChild!.textContent!==action)panel.firstElementChild!.textContent=action;
    panel.classList.toggle('urgent',!cue.distance);
    if(panel.lastElementChild!.textContent!==target)panel.lastElementChild!.textContent=target;
  }
  $('keys').classList.toggle('show',session.help??(!compact&&(g.state==='grid'||!!g.practice)));
  $('keys').classList.toggle('pinned',!!session.help);
  $('keys').classList.toggle('rig',!!session.wheelButtons&&document.documentElement.dataset.device==='keys');
  text('perf',session.readout?session.world.backend+(session.world.status?' · '+session.world.status:''):'');
}
