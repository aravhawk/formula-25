import {compounds,conditions,wings} from './setup.js';
import {strategyNote} from './weather.js';
import {pitAdvice,stopsRequired} from './strategy.js';
import {formatTime} from './data.js';
import {signedTime} from './hud.js';
import {bestLap} from './timing.js';

const stat=(key,value)=>'<div><dt>'+key+'</dt><dd>'+value+'</dd></div>';
const sector=(value,i,delta)=>{
  const diff=delta?.[i];
  return '<div><dt>Sector '+(i+1)+'</dt><dd>'+(Number.isFinite(value)?value.toFixed(3):'—')+'</dd>'+
    (Number.isFinite(diff)?'<small class="'+(diff<=0?'gain':'loss')+'">'+signedTime(diff)+'</small>':'')+'</div>';
};
export function sectorTimes(game){
  return '<dl class="split-row">'+game.splits.map((val,i)=>sector(val,i,game.sectorDelta)).join('')+'</dl>';
}

const wheels=['Front left','Front right','Rear left','Rear right'];
function corner(d,i){
  const tyres=d.tyres,temp=Math.round(tyres.temp[i]),brake=Math.round(tyres.disc[i]),life=Math.round(100-tyres.wear[i]*100);
  const diff=temp-compounds[d.tyre].peak,color=diff>17?'#ff776c':diff<-17?'#7ecbff':'#64e6a8';
  return '<div class="corner" style="--thermal:'+color+'"><div><span>'+wheels[i]+'</span><b>'+temp+' °C</b></div>'+
    '<div class="wear"><i style="width:'+life+'%"></i></div><div><span>'+life+'% life</span><span>Disc '+brake+' °C</span></div>'+
    (tyres.flat[i]>.08?'<small>Flat spot</small>':'')+'</div>';
}
export function report(game){
  const d=game.player,air=conditions[game.setup.weather],advice=pitAdvice(game);
  const required=stopsRequired(game,d);
  const rule=required&&game.event.round===8&&d.stops<2?(required===1?'One stop remaining':'Two stops remaining'):
    required?'Fit a different compound before the flag':'';
  return '<section class="engineer"><div class="summary"><h3>Car status</h3><span>'+air.label+' · '+Math.round(d.trackTemp)+' °C track</span></div>'+
    '<dl class="stats">'+stat('Fuel',d.fuel.toFixed(1)+' kg')+stat('Front wing',Math.round(100-100*d.damage)+'%')+
    stat('Battery',Math.round(d.energy*100)+'%')+stat('Aero',wings[d.wing].label)+'</dl>'+
    '<div class="summary"><h3>Tyres</h3><span style="color:'+compounds[d.tyre].color+'">'+d.tyre+' · '+d.stops+' stop'+(d.stops===1?'':'s')+'</span></div>'+
    '<div class="corners">'+wheels.map((_,i)=>corner(d,i)).join('')+'</div>'+
    (game.drying?'<p class="strategy">'+strategyNote(game)+'</p>':'')+
    (advice?'<p class="strategy">'+advice+'</p>':'')+
    (game.warnings?'<p class="strategy">Track limits · '+game.warnings+' infringement'+(game.warnings===1?'':'s')+
      (d.penalties?' · +'+d.penalties+' s':'')+'</p>':'')+
    (d.penalties&&!game.warnings?'<p class="strategy">Time penalty · +'+d.penalties+' s</p>':'')+
    (rule?'<p class="strategy">'+rule+'</p>':'')+
    '<div class="summary"><h3>Timing</h3><span>'+(game.targetTime?'P1 target '+formatTime(game.targetTime):
      game.trial&&game.ghost?'Personal best '+formatTime(game.ghost.time):
      d.lapTimes.length?'Best lap '+formatTime(bestLap(d)):'Elapsed '+formatTime(game.raceTime))+'</span></div>'+
    sectorTimes(game)+'</section>';
}
