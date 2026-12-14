import {input,type Device} from './menu.ts';
import {padLabels,type PadLabels} from './gamepad.ts';
import {wheelLabel,wheelProfile,type WheelAction} from './wheel-input.ts';

export type ControlDevice=Device|'rig';
interface Binding {
  id:keyof typeof short|'clutch';
  label:string;
  keys:string[];
  note?:string;
  pad?:keyof PadLabels;
  touch?:string;
}
type Keycap=[cap:string,width?:number,action?:(keyof typeof short)|null,kind?:'gap'];

// One list of bindings feeds the Controls screen, the pause menu, the loading screen and the cockpit card.
const K=(key:string)=>'<kbd>'+key+'</kbd>';
export const bindings:Binding[]=[
  {id:'throttle',label:'Throttle',keys:['W','↑'],pad:'r2',touch:'THR'},
  {id:'brake',label:'Brake',keys:['S','↓'],pad:'l2',touch:'BRK'},
  {id:'steer',label:'Steer',keys:['A','D','←','→'],pad:'stick',touch:'‹ ›'},
  {id:'ers',label:'ERS overtake',note:'Hold to deploy the battery. Braking recharges it.',keys:['Shift'],pad:'south',touch:'ERS'},
  {id:'drs',label:'DRS',note:'Hold in a dry zone. From lap two, stay within one second at detection. A tone signals the opening point.',keys:['Space'],pad:'east',touch:'DRS'},
  {id:'clutch',label:'Start clutch',note:'With clutch starts enabled, hold to arm the lights and release at lights out.',keys:['Space'],pad:'east',touch:'Clutch'},
  {id:'bias',label:'Front brake bias',note:'Fine adjustment on keyboard. D-pad left cycles bias outside time trials.',keys:[',','.'],pad:'left',touch:'Pause'},
  {id:'down',label:'Shift down',touch:'−',note:'Using a paddle switches the gearbox to manual.',keys:['Q'],pad:'l1'},
  {id:'up',label:'Shift up',touch:'+',keys:['E'],pad:'r1'},
  {id:'pit',label:'Box this lap',note:'Press again to cancel. The crew handles pit entry and service.',keys:['B'],pad:'west'},
  {id:'tyre',label:'Next tyre compound',keys:['T'],pad:'north'},
  {id:'reverse',label:'Reverse',note:'At a standstill. Press again for first gear.',keys:['R'],pad:'down'},
  {id:'line',label:'Racing line',keys:['L'],pad:'up'},
  {id:'hud',label:'Cycle HUD',keys:['V'],pad:'right',touch:'HUD'},
  {id:'wheel',label:'Wheel display',note:'Cycle through driving data, tyres and strategy.',keys:['M'],pad:'l3',touch:'Wheel'},
  {id:'mirrors',label:'Check mirrors',note:'Hold to magnify both mirrors and check the gap behind.',keys:['C'],pad:'r3',touch:'Mirrors'},
  {id:'retry',label:'Restart time trial',note:'Immediately start a fresh flying lap.',keys:['Y'],pad:'left'},
  {id:'help',label:'Show controls',keys:['H'],pad:'select'},
  {id:'full',label:'Fullscreen',note:'Hold Esc to leave fullscreen.',keys:['F']},
  {id:'pause',label:'Pause',keys:['Esc'],pad:'start'}
];
const short={throttle:'Throttle',brake:'Brake',steer:'Steer',ers:'ERS',drs:'Clutch / DRS',down:'Gear −',up:'Gear +',pit:'Pit',tyre:'Tyres',reverse:'Reverse',line:'Line',hud:'HUD',wheel:'Dash',mirrors:'Mirrors',bias:'Bias',retry:'Retry',help:'Help',full:'Full',pause:'Pause'};
const rows:Keycap[][]=[
  [['Esc',1.4,'pause'],['',9.6,null,'gap'],['↑',1,'throttle']],
  [['Tab',1.5],['Q',1,'down'],['W',1,'throttle'],['E',1,'up'],['R',1,'reverse'],['T',1,'tyre'],['Y',1,'retry'],['U'],['I'],['O'],['P'],['',.5,null,'gap'],['←',1,'steer'],['↓',1,'brake'],['→',1,'steer']],
  [['Caps',1.8],['A',1,'steer'],['S',1,'brake'],['D',1,'steer'],['F',1,'full'],['G'],['H',1,'help'],['J'],['K'],['L',1,'line'],[';']],
  [['Shift',2.3,'ers'],['Z'],['X'],['C',1,'mirrors'],['V',1,'hud'],['B',1,'pit'],['N'],['M',1,'wheel'],[',',1,'bias'],['.',1,'bias'],['Shift',1.9,'ers']],
  [['Ctrl',1.4],['Alt',1.4],['Space',6.6,'drs'],['Alt',1.4],['Ctrl',1.4]]
];
function keyboard(){
  return '<div class="kb" aria-hidden="true">'+rows.map(row=>'<div>'+row.map(([cap,width=1,action,kind])=>
    '<i class="'+(kind||'key')+(action?' on':'')+'" style="--w:'+width+'"'+(action?' data-a="'+action+'"':'')+'>'+cap+(action?'<em>'+short[action]+'</em>':'')+'</i>').join('')+'</div>').join('')+'</div>';
}
function gamepad(){
  const tag=(x:number,y:number,anchor:string,button:string,label:string)=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'"><tspan class="b">'+button+'</tspan><tspan dx="8">'+label+'</tspan></text>';
  const p=padLabels(input.family);
  return '<svg class="padmap" viewBox="-150 0 940 350" role="img" aria-label="Gamepad layout">'+
    '<g class="lead"><path d="M185 62V40M455 62V40M150 100H74M490 100h76M179 165H74M452 140h114M477 165l89 9M452 190l114 16M415 177v113M290 156v134M350 144V70M265 194l-191 9M265 236H74M375 241v21h191"/></g>'+
    '<path class="shell" d="M170 108q150-22 300 0 70 12 95 142 10 70-35 68-35-3-75-68H185q-40 65-75 68-45 2-35-68 25-130 95-142z"/>'+
    '<g class="part"><rect x="150" y="62" width="70" height="24" rx="8" data-a="brake"/><rect x="420" y="62" width="70" height="24" rx="8" data-a="throttle"/><rect x="150" y="92" width="84" height="15" rx="7" data-a="down"/><rect x="406" y="92" width="84" height="15" rx="7" data-a="up"/>'+
    '<circle cx="205" cy="165" r="26" data-a="steer"/><circle cx="375" cy="215" r="26" data-a="mirrors"/><rect x="243" y="207" width="22" height="16" data-a="retry"/><rect x="265" y="207" width="22" height="16" data-a="hud"/><rect x="256" y="194" width="18" height="21" data-a="line"/><rect x="256" y="215" width="18" height="21" data-a="reverse"/>'+
    '<circle cx="440" cy="140" r="12" data-a="tyre"/><circle cx="415" cy="165" r="12" data-a="pit"/><circle cx="465" cy="165" r="12" data-a="drs"/><circle cx="440" cy="190" r="12" data-a="ers"/>'+
    '<rect x="279" y="144" width="22" height="12" rx="6" data-a="help"/><rect x="339" y="144" width="22" height="12" rx="6" data-a="pause"/></g>'+
    '<g class="face"><text x="440" y="145">'+p.north+'</text><text x="415" y="170">'+p.west+'</text><text x="465" y="170">'+p.east+'</text><text x="440" y="195">'+p.south+'</text></g>'+
    tag(185,30,'middle',p.l2,'Brake')+tag(455,30,'middle',p.r2,'Throttle')+tag(66,105,'end',p.l1,'Shift down')+tag(574,105,'start',p.r1,'Shift up')+
    tag(66,170,'end',p.stick,'Steer')+tag(66,208,'end',p.up,'Racing line')+tag(66,241,'end',p.down,'Reverse')+
    tag(574,145,'start',p.north,'Next tyres')+tag(574,179,'start',p.east,'Clutch / DRS')+tag(574,211,'start',p.south,'ERS overtake')+
    tag(574,268,'start',p.r3,'Mirrors')+tag(440,312,'middle',p.west,'Box this lap')+tag(300,312,'end',p.select,'Show controls')+tag(350,60,'middle',p.start,'Pause')+'</svg>';
}
function touchpad(){
  return '<div class="touchmap" aria-hidden="true"><div><i>‹</i><i>›</i></div><div><i>ERS</i><i>DRS</i><i class="stop">BRK</i><i class="thr">THR</i></div></div>'+
    '<p class="sheet-text">For manual starts, hold Clutch and THR together, then release Clutch at lights out. Slide between the arrows to steer. Hold a pedal for full pressure and slide up to ease off. Tap the gauge to cycle the HUD and tap the steering wheel display for tyre and energy data. Hold the mirrors button to enlarge both reflections. Choose Manual to show the shift buttons. Pit calls, tyre choice, reverse and the racing line are in the pause menu.</p>';
}
const legend=(device:Device)=>'<ul class="legend">'+bindings.filter(b=>device==='keys'?b.keys:device==='pad'?b.pad:b.touch).map(b=>
  '<li data-a="'+b.id+'"><span class="caps">'+(device==='keys'?b.keys.map(K).join(''):K(device==='pad'?padLabels(input.family)[b.pad!]:b.touch!))+'</span><span><b>'+b.label+'</b>'+(b.note?'<small>'+b.note+'</small>':'')+'</span></li>').join('')+'</ul>';
function wheelLegend(){
  const note='<p class="sheet-text">Use Settings → Wheel &amp; pedals to calibrate your steering and pedal travel and assign buttons. Steering assist off gives a fixed steering ratio.</p>';
  if(!wheelProfile)return note;
  const pedals:Record<string,string>={steer:'Rim',throttle:'Pedal',brake:'Pedal'},alias:Record<string,WheelAction>={clutch:'drs',wheel:'page',ers:'boost'};
  return note+'<ul class="legend">'+bindings.map(b=>{
    const control=pedals[b.id]||wheelLabel(alias[b.id]||b.id as WheelAction,''),bias=b.id==='bias';
    const caps=bias?[wheelLabel('biasRear',','),wheelLabel('biasFront','.')]:[control||b.keys[0]];
    const note=bias?'Move 1% toward the rear or front.':control?(b.note||'Wheel &amp; pedals'):'Keyboard';
    return '<li data-a="'+b.id+'"><span class="caps">'+caps.map(K).join('')+'</span><span><b>'+b.label+'</b><small>'+note+'</small></span></li>';
  }).join('')+'</ul>';
}
// Full reference with a device switch. Call wireControls on the container after inserting it.
export function controlsPanel(device:ControlDevice){
  const tab=(id:ControlDevice,label:string)=>'<button data-device="'+id+'" aria-pressed="'+(id===device)+'">'+label+'</button>';
  return '<div class="controls" data-show="'+device+'" data-pad="'+input.family+'"><div class="chips" role="group" aria-label="Input device">'+tab('keys','Keyboard')+tab('pad','Gamepad')+tab('touch','Touch')+tab('rig','Wheel')+'</div>'+
    '<div class="controls-body" data-for="keys">'+keyboard()+legend('keys')+'</div>'+
    '<div class="controls-body" data-for="pad">'+gamepad()+legend('pad')+'</div>'+
    '<div class="controls-body" data-for="touch"><div>'+touchpad()+'</div>'+legend('touch')+'</div>'+
    '<div class="controls-body" data-for="rig">'+wheelLegend()+'</div></div>';
}
export function wireControls(root:HTMLElement){
  const panel=root.querySelector<HTMLElement>('.controls')!;
  for(const button of panel.querySelectorAll<HTMLButtonElement>('[data-device]'))button.onclick=()=>{
    panel.dataset.show=button.dataset.device;
    for(const b of panel.querySelectorAll<HTMLButtonElement>('[data-device]'))b.setAttribute('aria-pressed',String(b===button));
  };
  const light=(event:PointerEvent)=>{
    const id=event.type==='pointerover'&&event.target instanceof Element&&event.target.closest<HTMLElement>('[data-a]')?.dataset.a;
    const aliases:Record<string,string|undefined>={clutch:'drs',...(panel.dataset.show==='pad'?{bias:'retry',wheel:'steer'}:{})};
    for(const el of panel.querySelectorAll<HTMLElement|SVGElement>('[data-a]')){
      const key=el.dataset.a;
      el.classList.toggle('lit',key===id||!!id&&aliases[id]===key&&!el.closest('.legend'));
    }
  };
  panel.addEventListener('pointerover',light);panel.addEventListener('pointerleave',light);
}
// Compact card for the loading screen and the cockpit. CSS shows the variant for the device in use.
export function controlCard(){
  const row=(caps:string[],label:string)=>'<span>'+caps.map(K).join('')+'<b>'+label+'</b></span>',p=padLabels(input.family);
  const key=wheelLabel;
  const rig=!wheelProfile?'':'<div class="for-rig">'+row([key('down','Q'),key('up','E')],'Gears')+
    row([key('drs','Space')],'Clutch / DRS')+row([key('boost','Shift')],'ERS')+row([key('mirrors','C')],'Mirrors')+
    row([key('page','M')],'Wheel')+row([key('pause','Esc')],'Pause')+row([key('pit','B')],'Pit')+
    row([key('tyre','T')],'Tyres')+row([key('biasRear',','),key('biasFront','.')],'Bias')+
    row([key('reverse','R')],'Reverse')+row(['V'],'HUD')+'</div>';
  return rig+'<div class="for-keys">'+row(['W'],'Throttle')+row(['S'],'Brake')+row(['A','D'],'Steer')+row(['Shift'],'ERS')+row(['Space'],'Clutch / DRS')+row(['Q','E'],'Gears')+row(['B'],'Pit')+row(['T'],'Tyres')+row(['V'],'HUD')+row(['M'],'Wheel')+row([',','.'],'Bias')+row(['C'],'Mirrors')+'</div>'+
    '<div class="for-pad">'+row([p.r2],'Throttle')+row([p.l2],'Brake')+row([p.stick],'Steer')+row([p.south],'ERS')+row([p.east],'Clutch / DRS')+row([p.l1,p.r1],'Gears')+row([p.west],'Pit')+row([p.north],'Tyres')+row([p.right],'HUD')+row([p.l3],'Wheel')+row([p.left],'Bias / retry')+row([p.r3],'Mirrors')+'</div>'+
    '<div class="for-touch">'+row(['THR'],'Throttle')+row(['BRK'],'Brake')+row(['‹','›'],'Steer')+row(['ERS'],'Battery')+row(['DRS'],'Rear wing')+row(['Pause'],'Pit and tyres')+'</div>';
}
