import {clamp} from './data.js';
import {compounds} from './setup.js';
import {STORE,RECOVERY_LIMIT} from './power-unit.js';
import {lapDelta} from './time-trial.js';

export const pages=['Drive','Tyres','Strategy'];
const ink='#f3fdff',dim='#acc2ce',green='#79ffc0',yellow='#ffcc5d',blue='#65ceff',red='#ff6754';

export function readings(d,game,page){
  const gear=d.reverse?'R':String(d.gear),speed=Math.round(d.speed*3.6);
  const lamps=Math.round(11*clamp((d.engineRPM-9200)/2940,0,1));
  const ready=game?.drsReady,position=game?.position??(game?game.order.indexOf(game.player)+1:1);
  const lap=game?Math.min(game.laps,d.completed+1):1;
  const rank=game?.practice?'FP':game?.trial?'TT':game?.qualifying?'Q':'P'+position;
  const delta=page===0&&(game?.ghost||game?.targetTime)?lapDelta(game,game.player.distance):null;
  const left=page===1?d.tyre:page===2?'BB '+d.bias+'%':game?.invalid?'INVALID':
    delta==null?rank+'  L'+lap:(game.ghost?'PB ':'P1 ')+(delta<0?'−':'+')+Math.abs(delta).toFixed(2);
  const mode=d.clutchHeld?'CLUTCH':d.pit?'PIT':game?.flag?game.flag.toUpperCase():d.requested?'BOX':d.drs?'DRS':ready?'DRS RDY':game?.drsIn?'DRS '+game.drsIn:d.boost?'DEPLOY':d.harvestKW>12?'REGEN':'ERS';
  const charge=Math.round(100*d.energy);
  const data=[page,gear,speed,lamps,left,mode,charge,d.manual];
  if(page===1)for(let i=0;i<4;i++)data.push(Math.round(d.tyres.temp[i]),Math.round((1-d.tyres.wear[i])*100));
  else if(page===2)data.push(d.fuel.toFixed(1),Math.round(100*(1-d.deployed/STORE)),Math.round(100*d.harvested/RECOVERY_LIMIT));
  else data.push(Math.round(d.braking*100),Math.round(d.throttle*100),game?.invalid?red:delta==null?yellow:delta<=0?green:red);
  return data;
}

export function instruments(c,data){
  const [page,gear,speed,lamps,left,mode,charge,manual]=data;
  const label=(x,y,text,size=13,colour=ink,align='left')=>{
    c.font='bold '+size+'px monospace';c.textAlign=align;c.fillStyle=colour;c.fillText(text,x,y);
  };
  const bar=(x,y,w,value,colour)=>{
    c.fillStyle='#283a42';c.fillRect(x,y,w,5);
    c.fillStyle=colour;c.fillRect(x,y,value*w/100,5);
  };
  const active=mode==='DRS'||mode==='DEPLOY',alert=['BOX','PIT','DRS RDY','CLUTCH'].includes(mode);
  c.fillStyle='#071013';c.fillRect(259,127,249,108);
  c.fillStyle='#172931';c.fillRect(259,127,249,21);
  const flag=mode==='YELLOW'?yellow:mode==='GREEN'?green:mode==='BLUE'?blue:'';
  if(flag){c.fillStyle=flag;c.fillRect(374,127,134,21);}
  label(267,143,left,16,page===1?compounds[left].color:page===0?data[10]:yellow);
  label(500,143,mode+' '+charge+'%',16,flag?'#071013':active?green:alert?yellow:charge<10?red:ink,'right');
  const up=manual&&lamps>=10&&gear!=='8'&&gear!=='R';
  if(page===0){
    c.fillStyle='#384b51';c.fillRect(334,154,1,56);
    label(298,197,gear,53,up?red:ink,'center');label(421,197,speed,55,ink,'center');
    label(298,210,manual?'MANUAL':'GEAR',11,dim,'center');label(421,210,'KM/H',11,dim,'center');
    label(266,229,'BRK',12,dim);bar(292,222,83,data[8],red);
    label(386,229,'THR',12,dim);bar(412,222,83,data[9],green);
  }else{
    label(383,187,gear,43,up?red:ink,'center');label(383,217,speed,24,ink,'center');
    if(page===1){
      for(let i=0;i<4;i++){
        const x=269+i%2*161,y=i<2?174:214,temp=data[8+i*2],life=data[9+i*2];
        const diff=temp-compounds[left].peak;
        label(x+34,y,temp+'°',24,diff>17?red:diff<-17?blue:green,'center');
        bar(x+3,y+6,62,life,life>35?green:life>15?yellow:red);
      }
    }else{
      label(304,169,'FUEL KG',13,dim,'center');label(304,198,data[8],23,ink,'center');
      label(304,222,'BATT',12,dim,'center');bar(274,226,60,charge,green);
      label(456,169,'DEP LEFT',13,dim,'center');bar(426,178,60,data[9],yellow);
      label(456,210,'RECOVER',13,dim,'center');bar(426,219,60,data[10],blue);
    }
  }
  for(let i=0;i<lamps;i++){
    c.fillStyle=i<5?'#53fd99':i<8?'#ffc745':'#ff4643';
    c.shadowColor=c.fillStyle;c.shadowBlur=11;
    c.beginPath();c.arc(292+i*17.9,111,4.3,0,Math.PI*2);c.fill();
    c.shadowBlur=0;c.fillStyle='#ffffffc9';
    c.beginPath();c.arc(292+i*17.9,110.5,2,0,Math.PI*2);c.fill();
  }
}
