import type {Session} from './session.ts';
import type {Classification} from './field.ts';
import {element as $} from './dom.ts';
import './interface.css';
import './race.css';
import './style.css';
import {restoreGame,restoreSession,validateCheckpoint,type Mode,type Weekend,type SessionSetup} from './checkpoint.ts';
import {SessionSaves,loadRace,removeRace} from './session-saves.ts';
import {SaveConflict,type SaveRecord} from './save-store.ts';
import {measureDisplay} from './frame-pacer.ts';
import {Circuit} from './circuit.ts';
import {GrandPrix,FlyingLap,qualifyingSlot,setupCircuit} from './racing.ts';
import {TimeTrial,personalBest} from './time-trial.ts';
import {conditions,setupFor,type Compound} from './setup.ts';
import {presets,drivingSettings,presetName,choosePreset,assistsFor} from './driving.ts';
import {lenses,displays} from './driver-view.ts';
import {icon,openSetup,updateConsole} from './garage.ts';
import {report,sectorTimes,maxComparison,finishExplanation} from './engineer.ts';
import {signedTime} from './hud.ts';
import {bestLap,qualifyingField,qualifyingBest} from './timing.ts';
import {raceTiming} from './race-timing.ts';
import {flag,seasonData as json} from './assets.ts';
import {mod,colors,formatTime,read,write,DRIVER,type RaceEvent,type Entrant,type Sprints,type QualifyingTimes} from './data.ts';
import {championshipTable,recordResult,type RoundResult} from './championship.ts';
import {controlsPanel,wireControls,controlCard,type ControlDevice} from './controls.ts';
import {input,blip,moveFocus,watchGamepad,hintBar,glyph,fullscreen} from './menu.ts';
import {padLabels,type PadLabels} from './gamepad.ts';
import {mixPanel} from './mixer.ts';
import {calibrate} from './wheel-setup.ts';
import {wheelProfile} from './wheel-input.ts';
import {dualsense} from './dualsense.ts';

type View=keyof typeof views;
type Preference=[id:string,label:string,options:[string,string][],fallback:string,note:string];
interface InstallPrompt extends Event {prompt:()=>Promise<unknown>}

measureDisplay();
const pad=(i:number)=>String(i).padStart(2,'0'),safe=(s:unknown)=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
const cache=new Map<number,Promise<Circuit>>();
const saved=read<RoundResult[]>('championship',[]);
let rounds=Array.isArray(saved)?saved:[];
const savedSprints=read<RoundResult[]>('sprintResults',[]);
let sprintResults=Array.isArray(savedSprints)?savedSprints:[];
let sprints:Sprints={},isSprint=false;
let events:RaceEvent[]=[],references:QualifyingTimes[]=[],outlines:number[][]=[];
let idx=0,mode:Mode='gp',view:View='race',gridSlot=9,qualResult:number|null=null;
let track:Circuit|null=null,active:Session|null=null,loading=false;
let dialogClose:(()=>void)|null=null;
let carSetup=setupFor(),raceTyre=carSetup.tyre,trialTyre:Compound='SOFT';
const teams={red_bull:'Red Bull Racing',mclaren:'McLaren',ferrari:'Ferrari',mercedes:'Mercedes',williams:'Williams',rb:'Racing Bulls',haas:'Haas',aston_martin:'Aston Martin',alpine:'Alpine',sauber:'Kick Sauber'};
const tips=['Brake in a straight line, then ease off as you turn in.','ERS recharges under braking. Spend it on the exit of slow corners.','DRS only opens inside a zone. Braking closes the wing.','Soft tyres are quickest but wear fastest. Hard tyres last longest.','Kerbs unsettle the car. Use them on exit and keep off them under braking.','Stopped against a barrier? Press R to select reverse.'];
const day=(e:RaceEvent)=>new Date(e.date+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'});
const longDay=(e:RaceEvent)=>new Date(e.date+'T12:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'long',timeZone:'UTC'});
const arrow=icon('right');
const light=(e:RaceEvent)=>({day:'Daylight',night:'Floodlit',dusk:'Dusk'}[e.light]||'Daylight');
const bind=(id:string,fn:()=>void)=>$(id).onclick=fn;
function outline(round:number,marker?:boolean){
  const line=outlines[round-1];if(!line)return '';
  let d='M';for(let i=0;i<line.length;i+=2)d+=(i?'L':'')+line[i]+' '+line[i+1];
  d+='Z';
  const motion=marker&&!matchMedia('(prefers-reduced-motion: reduce)').matches;
  return '<svg viewBox="-35 -35 1070 670"><path class="trace" pathLength="1" d="'+d+'"/>'+
    (motion?'<circle r="34"><animateMotion dur="18s" repeatCount="indefinite" path="'+d+'"/></circle>':'<circle cx="'+line[0]+'" cy="'+line[1]+'" r="25"/>')+'</svg>';
}
function hints(){
  const open=$('sheet').open;
  $('sheetHints').innerHTML=hintBar([['nav','Navigate'],['ok','Select'],['back',$('sheet').classList.contains('pause-sheet')?'Resume':'Back']]);
  $('hints').innerHTML=hintBar([['nav','Navigate'],['ok','Select'],['tabs','Switch screen'],...(view==='race'&&mode!=='season'?[['circuit','Change circuit']]:[]),view==='race'?['controls','Controls']:['back','Back']])+
    '<span class="legal">Unofficial fan game</span>';
  for(const el of document.querySelectorAll<HTMLElement>('[data-glyph]'))el.innerHTML=input.device==='touch'?'':glyph(el.dataset.glyph!);
  for(const el of document.querySelectorAll<HTMLElement>('kbd[data-pad]'))el.textContent=padLabels(input.family)[el.dataset.pad as keyof PadLabels];
  const panel=$('controlsBody').firstElementChild as HTMLElement|null;
  if(!open&&view==='controls'&&panel?.dataset.show!==input.device)controlsView();
  // An open reference, in the pause menu too, takes the labels of the pad now in use and keeps its tab.
  for(const stale of document.querySelectorAll<HTMLElement>('.controls:not([data-pad="'+input.family+'"])')){
    const root=stale.parentElement!,current=document.activeElement;
    const tab=current instanceof HTMLElement&&stale.contains(current)&&current.dataset.device;
    stale.outerHTML=controlsPanel(stale.dataset.show as ControlDevice);wireControls(root);
    if(tab)root.querySelector<HTMLElement>('[data-device="'+tab+'"]')?.focus();
  }
}
const cards=()=>{$('keys').innerHTML=$('loadKeys').innerHTML=controlCard();};
input.changed=()=>{cards();hints();};
function show(tag:string,title:string,content:string,after?:(()=>void)|null,kind=''){
  const keep=$('sheet').open&&document.activeElement?.id;
  const scroll=keep&&kind==='pause-sheet'&&$('sheet').className===kind?$('sheet').scrollTop:0;
  $('dialogTag').textContent=tag;$('dialogTitle').textContent=title;$('sheetBody').innerHTML=content;$('sheet').className=kind;
  dialogClose=after||null;if(!$('sheet').open)$('sheet').showModal();$('sheet').scrollTop=scroll;
  (keep&&$('sheetBody').querySelector<HTMLElement>('#'+keep)||$('sheetBody').querySelector<HTMLElement>('[data-first]')||$('sheetBody').querySelector('button')||$('closeSheet')).focus({preventScroll:input.device==='touch'});
  hints();
}
function close(){
  if(active?.playback){active.playback.stop();return;}
  if(!$('sheet').open)return;
  $('sheet').close();const fn=dialogClose;dialogClose=null;fn?.();hints();
}
$('closeSheet').onclick=close;$('sheet').oncancel=e=>{e.preventDefault();close();};
$('sheet').addEventListener('click',e=>{if(e.target===$('sheet'))close();});
// Show a short list of options as one row of buttons. The select stays the source of truth.
function chips(id:string,focus=false){
  const select=$(id) as HTMLSelectElement;let row=select.nextElementSibling;
  if(!row?.classList.contains('chips')){
    row=document.createElement('div');row.className='chips';row.setAttribute('role','group');
    row.setAttribute('aria-label',select.getAttribute('aria-label')!);select.hidden=true;select.after(row);
  }
  row.replaceChildren(...[...select.options].map(option=>{
    const button=document.createElement('button');button.type='button';
    button.textContent=option.dataset.short||option.textContent;button.title=option.textContent!;
    button.setAttribute('aria-pressed',String(option.value===select.value));button.disabled=select.disabled;
    button.onclick=()=>{select.value=option.value;select.dispatchEvent(new Event('change'));chips(id,true);};
    return button;
  }));
  if(focus)row.querySelector<HTMLElement>('[aria-pressed=true]')?.focus();
}
const views={race:null,calendar:calendarView,standings:standingsView,controls:controlsView,settings:settingsView};
// Remember a focus the menu chose itself, so it can move to Race once the circuit has loaded.
let chosen:HTMLElement|null=null;
for(const type of ['keydown','pointerdown'])addEventListener(type,()=>{chosen=null;},true);
function focusFirst(){
  const scope=$('sheet').open?$('sheetBody'):$('view-'+view);
  chosen=scope.querySelector<HTMLElement>('[data-first]:not(:disabled)')||scope.querySelector<HTMLElement>('[aria-current]')||scope.querySelector<HTMLElement>('button:not(:disabled)');
  chosen?.focus({preventScroll:true});
}
function go(name:View){
  view=name;$('garage').dataset.view=name;
  for(const id of Object.keys(views))$('view-'+id).hidden=id!==name;
  for(const b of $('tabs').querySelectorAll('button'))b.dataset.view===name?b.setAttribute('aria-current','page'):b.removeAttribute('aria-current');
  views[name]?.();hints();scrollTo(0,0);focusFirst();
}
for(const b of $('tabs').querySelectorAll('button'))b.onclick=()=>go(b.dataset.view as View);
document.querySelector<HTMLElement>('.brand')!.onclick=event=>{event.preventDefault();go('race');};
function gridLabel(){
  const option=$('grid').options[0];
  option.textContent='P'+(gridSlot+1)+(qualResult===0?' · No qualifying time':qualResult?' · Set by your qualifying lap':' · Verstappen’s 2025 '+(isSprint?'Sprint ':'')+'grid slot');option.dataset.short='P'+(gridSlot+1);
}
async function select(index:number,format='gp',savedSprint?:boolean){
  if(!events.length)return;
  idx=mod(index,24);const e=events[idx],champ=mode==='season';
  const sprint=sprints[e.round];
  isSprint=Boolean(mode!=='trial'&&sprint&&(savedSprint??(champ?!sprintResults.some(r=>r.round===e.round)&&rounds.length<e.round:format==='sprint')));
  $('formatWrap').hidden=!sprint||mode!=='gp';$('format').value=isSprint?'sprint':'gp';
  $('start').disabled=$('school').disabled=true;track=null;qualResult=null;
  gridSlot=Math.max(0,isSprint?sprint.grid.indexOf(DRIVER.code):e.grid.findIndex(c=>c.id===DRIVER.code));
  $('grid').disabled=isSprint;
  if(isSprint)$('grid').value='race';
  $('venue').textContent=e.name;
  $('venue').style.fontSize=Math.min(1,9/e.name.length)+'em';
  $('eventTitle').textContent=isSprint?'Sprint':'Grand Prix';
  $('city').textContent=e.city;
  $('city').toggleAttribute('data-long',e.city.length>11);
  $('country').src=flag(e.round);
  $('roundLabel').textContent='Round '+pad(e.round)+' / 24';$('eventDate').textContent=longDay(e)+' 2025';$('circuitName').textContent=e.circuit;
  $('factLength').textContent=(e.length/1000).toFixed(3)+' km';$('factLaps').textContent=(isSprint?sprint.laps:e.laps)+' laps';
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches)document.querySelector('.event-copy')!.animate(
    [{transform:'translateX(-12px)',opacity:.25},{transform:'translateX(0)',opacity:1}],{duration:270,easing:'ease-out'});
  $('prev').disabled=$('next').disabled=champ;
  for(const key of ['gp','season','trial'] as const)$(key+'Mode').setAttribute('aria-pressed',String(mode===key));
  $('trackMap').innerHTML=outline(e.round,true);
  gridLabel();updateDistance();setStartLabel();hints();
  try{
    if(!cache.has(e.round))cache.set(e.round,json(pad(e.round)).then(data=>setupCircuit(new Circuit(data),e)));
    const fetched=await cache.get(e.round)!;if(events[idx]!==e)return;
    track=fetched;$('school').disabled=false;$('start').disabled=champ&&rounds.length>=24;
    if(view==='race'&&!$('sheet').open&&(document.activeElement===document.body||document.activeElement===chosen))focusFirst();
  }catch(err){cache.delete(e.round);if(events[idx]===e)show('Circuit','Unable to load circuit','<p class="sheet-text">Reload the page to retry the circuit download.</p>');}
}
const laps=()=>{const choice=$('distance').value,full=isSprint?sprints[events[idx].round].laps:events[idx].laps;return choice==='full'?full:choice==='half'?Math.ceil(full/2):Number(choice);};
function updateDistance(){const e=isSprint?sprints[events[idx].round]:events[idx];$('distance').options[2].textContent='50% · '+Math.ceil(e.laps/2)+' laps';$('distance').options[3].textContent='Full · '+e.laps+' laps';}
function setStartLabel(){
  const done=mode==='season'&&rounds.length===24,qualify=$('grid').value==='qualify';
  $('start').innerHTML='<strong>'+(done?'Season complete':mode==='trial'?'Start trial':qualify?'Qualify':isSprint?'Start sprint':'Start race')+'</strong>'+icon('chevrons');
  const e=events[idx],air=conditions[carSetup.weather];
  $('conditions').textContent=light(e)+' · '+air.temperature+' °C track';
  $('tune').title=carSetup.tyre+' · '+carSetup.wing+' · '+carSetup.bias+'% front';
  updateConsole(e,mode,show,close);
  if(!restoringSetup)write('weekend',weekend());
}
$('start').dataset.first='';
$('format').onchange=()=>select(idx,$('format').value);
bind('prev',()=>select(idx-1));bind('next',()=>select(idx+1));
function changeMode(next:Mode){
  mode=next;
  carSetup.tyre=mode==='trial'?trialTyre:raceTyre;
}
function switchMode(next:Mode){
  if(next===mode)return;
  changeMode(next);
  select(mode==='season'?Math.min(23,rounds.length):idx);
  if(mode==='season'&&rounds.length===24)go('standings');
}
for(const key of ['gp','season','trial'] as const)bind(key+'Mode',()=>switchMode(key));
$('weather').onchange=()=>{
  carSetup.weather=$('weather').value;
  raceTyre=conditions[carSetup.weather].tyre;
  trialTyre=carSetup.weather==='dry'?'SOFT':raceTyre;
  carSetup.tyre=mode==='trial'?trialTyre:raceTyre;
  if(Number.isFinite(qualResult))select(idx);else setStartLabel();
};
bind('tune',()=>{if(track)openSetup({event:events[idx],laps:mode==='trial'?1:laps(),setup:carSetup,
  qualifying:mode!=='trial'&&$('grid').value==='qualify',show,close,commit:draft=>{
    carSetup=draft;
    if(mode==='trial')trialTyre=draft.tyre;else raceTyre=draft.tyre;
    setStartLabel();
  }});});
$('grid').onchange=$('difficulty').onchange=$('distance').onchange=setStartLabel;
function calendarDetail(i:number){
  const e=events[i],times=references[e.round-1]||{},best=Object.entries(times).sort((a,b)=>a[1]-b[1])[0],sprint=sprints[e.round];
  const surname=(id:string)=>(e.grid.find(c=>c.id===id)?.name||id).split(' ').slice(1).join(' ');
  const fact=(label:string,value:string)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
  $('calDetail').innerHTML=outline(e.round)+'<p class="label">Round '+e.round+' · '+longDay(e)+'</p><h3>'+safe(e.name)+'</h3><p class="where">'+safe(e.circuit)+', '+safe(e.city)+'</p><dl class="facts">'+
    fact('Lap',(e.length/1000).toFixed(3)+' km')+fact('Grand Prix',e.laps+' laps')+(sprint?fact('Sprint',sprint.laps+' laps'):'')+fact('Light',light(e))+
    (best?fact('Fastest in qualifying',safe(surname(best[0]))+' '+formatTime(best[1])):'')+
    fact('Verstappen','Grid P'+(e.grid.findIndex(c=>c.id===DRIVER.code)+1)+(times[DRIVER.code]?' · '+formatTime(times[DRIVER.code]):''))+'</dl>';
}
function calendarView(){
  const champ=mode==='season';
  $('calendarNote').textContent=champ?'The championship runs in calendar order. Choosing a round here sets up a single race.':'';
  $('calList').innerHTML=events.map((e,i)=>{
    const done=champ&&i<rounds.length,tag=done?'Done':sprints[e.round]?'Sprint':'';
    return '<button class="round" data-round="'+i+'"'+(idx===i?' aria-current="true"':'')+'><span class="no">'+pad(e.round)+'</span><img class="flag" src="'+flag(e.round)+'" alt=""><span><strong>'+safe(e.name)+'</strong><small>'+safe(e.city)+'</small></span><time>'+(tag?'<em>'+tag+'</em>':'')+day(e)+'</time></button>';
  }).join('');
  for(const b of $('calList').querySelectorAll('button')){
    b.onclick=()=>{if(mode==='season')changeMode('gp');select(Number(b.dataset.round));go('race');};
    b.onfocus=b.onpointerenter=()=>calendarDetail(Number(b.dataset.round));
  }
  calendarDetail(idx);
}
bind('chooseMap',()=>go('calendar'));
function teamCell(r:Entrant){return '<i style="--team:'+(colors[r.team]||'#aaa')+'"></i>'+safe(r.id===DRIVER.id?DRIVER.name:r.name);}
function standingsView(){
  const rows=championshipTable([...rounds,...sprintResults]),top=Math.max(1,rows[0]?.points||0);
  $('standingsTag').textContent=rounds.length+' of 24 rounds scored';
  $('standingsActions').innerHTML=rows.length?'<button id="newSeason" class="secondary">Reset championship</button>':'<button id="enterSeason" class="primary" data-first>Enter championship'+arrow+'</button>';
  $('standingsBody').innerHTML=rows.length?'<table class="board"><thead><tr><th>Pos</th><th>Driver</th><th>Team</th><th>Wins</th><th>Points</th></tr></thead><tbody>'+rows.map((r,i)=>
    '<tr class="'+(r.id===DRIVER.id?'you':'')+'"><td>'+pad(i+1)+'</td><td>'+teamCell(r)+'</td><td>'+(teams[r.team]||'')+'</td><td>'+r.places[0]+'</td><td><span class="pts" style="--p:'+(r.points/top).toFixed(3)+'"></span>'+r.points+'</td></tr>').join('')+'</tbody></table>':
    '<p class="empty">No rounds scored yet. The championship runs all 24 Grands Prix and the six Sprints in calendar order, and saves your results in this browser.</p><table class="board entry"><thead><tr><th>No.</th><th>Driver</th><th>Team</th></tr></thead><tbody>'+
    Object.keys(teams).flatMap(team=>(events[0]?.grid||[]).filter(c=>c.team===team)).map((c,i)=>'<tr class="'+(c.id===DRIVER.code?'you':'')+'"><td>'+pad(i+1)+'</td><td>'+teamCell(c)+'</td><td>'+teams[c.team]+'</td></tr>').join('')+'</tbody></table>';
  if(document.getElementById('enterSeason'))bind('enterSeason',()=>{changeMode('season');select(0);go('race');});
  if(document.getElementById('newSeason'))bind('newSeason',()=>{show('Championship','Reset championship?','<p class="sheet-text">This removes the saved results from all '+rounds.length+' completed rounds on this browser.</p><div class="sheet-actions"><button class="secondary" id="keep" data-first>Keep results</button><button class="primary" id="reset">Reset'+arrow+'</button></div>',null,'narrow');
    bind('keep',close);bind('reset',async()=>{
      const record:SaveRecord|null|undefined=await loadRace().catch(()=>null);
      if(record?.snapshot?.setup?.mode==='season'){
        try{await removeRace(record.owner);}catch{close();await refreshContinue();return;}
      }
      await refreshContinue();rounds=[];sprintResults=[];write('sprintResults',sprintResults);write('championship',rounds);close();changeMode('season');select(0);standingsView();});});
}
function controlsView(){$('controlsBody').innerHTML=controlsPanel(input.device);wireControls($('controlsBody'));}
const prefs:[string,Preference[]][]=[
  ['Graphics',[
    ['fieldOfView','Field of view',Object.entries(lenses),'normal','Choose a vertical field of view from the driver’s seat. A wider angle shows more of the track on either side.'],
    ['headMotion','Head motion',[['on','On'],['off','Off']],'on','Follow cornering and braking loads, suspension movement and a small glance into the turn. Reduced motion on your device overrides this setting.'],
    ['display','Race HUD',Object.entries(displays),'full','Compact shows the map, timing and warnings. Wheel only leaves instruments on the steering wheel, plus the start lights, radio and touch controls. Press V to cycle.'],
    ['halo','Halo pillar',[['soft','Translucent'],['solid','Solid']],'soft','A translucent centre pillar makes it easier to see the car ahead with a single screen. Solid shows the full cockpit frame.'],
    ['quality','Quality',[['auto','Adaptive'],['ultra','Ultra'],['performance','Performance']],'auto','Ultra adds sharper shadows and mirrors and a higher resolution ceiling. Resolution adjusts to target 120 fps on high-refresh displays.'],
    ['readout','Frame readout',[['on','On'],['off','Off']],'off','Shows resolution, average fps and p95 frame time. At 120 fps each frame has 8.33 ms.']]],
  ['Driving',[
    ['brakeAssist','Braking assist',[['on','On'],['off','Off']],'off','Brakes for corners using the reference line. You still steer, accelerate and brake for traffic.'],
    ['traction','Traction control',[['full','Full'],['medium','Medium'],['off','Off']],'medium','Full limits rear wheelspin. Medium lets the rear slide under power. With traction control off, feed in the throttle gently in low gears.'],
    ['abs','Anti-lock brakes',[['on','On'],['off','Off']],'on','Off is how the real car runs. Full brake pressure at low speed locks the front tyres and the car goes straight on.'],
    ['steering','Steering assist',[['on','On'],['off','Off']],'on','On follows part of each corner for you and catches a slide, which suits a keyboard. Off steers the front wheels directly.'],
    ['gearbox','Gearbox',[['auto','Automatic'],['manual','Manual']],'auto','Automatic shifts for you. A paddle press takes manual control at any time.'],
    ['starts','Race start',[['auto','Automatic'],['clutch','Clutch']],'auto','Hold Space, the DRS button on your gamepad or Clutch on touch. Aim for 9,500 RPM and release at lights out. Releasing under power too soon adds five seconds.'],
    ['line','Racing line',[['on','On'],['off','Off']],'on','Draws the recorded 2025 line on the road.'],
  ]],
  ['Controller',[
    ['vibration','Controller vibration',[['strong','Strong'],['on','Standard'],['light','Light'],['off','Off']],'strong','Engine, gear shifts, braking, cornering load, slides, kerbs, surfaces and contact all reach the controller. Xbox controllers in Chrome and Edge on Windows also rumble in the triggers.'],
    ['triggers','Adaptive triggers',[['on','On'],['off','Off']],'on','PlayStation DualSense only, over USB or Bluetooth in Chrome or Edge. L2 and R2 push back from the first touch and build towards the end of travel. L2 gets heavier with speed and braking load and judders when a tyre locks. R2 stiffens with engine load and buzzes on wheelspin, the rev limiter and gear changes. Test triggers lets you feel them outside a race. Connect the controller once and it reconnects on later visits.']]],
  ['Audio',[
    ['sound','Sound',[['on','On'],['off','Off']],'on','Mute all game audio or restore your saved mix.']]]
];
function settingsView(){
  const profiles='<h3>Driving preset</h3><div class="pref"><span id="presetName"></span><div id="profiles" class="chips" role="group" aria-label="Driving preset">'+
    Object.keys(presets).map(name=>'<button type="button">'+name+'</button>').join('')+
    '</div><p>Guided helps with corners and braking. Sport leaves braking to you. Simulation gives you the clutch, gears, brakes, steering and throttle with all assists and the racing line off. You can adjust each setting below.</p></div>';
  $('settingsBody').innerHTML='<div class="prefs"><div>'+profiles+prefs.map(([title,rows])=>'<h3>'+title+'</h3>'+rows.map(([id,label,options,,note])=>
    '<div class="pref"><span>'+label+'</span><select id="'+id+'" aria-label="'+label+'">'+options.map(([value,name])=>'<option value="'+value+'">'+name+'</option>').join('')+'</select><p>'+note+'</p></div>').join('')).join('')+
    '<button id="audioLevels" class="pref"><span>Audio mix</span><kbd>Adjust</kbd><p>Balance the engine, rivals, tyres, weather and menu sounds. Preview a pass using speed data from this circuit.</p></button>'+
    '<h3>Wheel &amp; gamepad</h3><button id="calibrateWheel" class="pref"><span>Wheel &amp; pedals</span><kbd>'+(wheelProfile?'Check inputs':'Calibrate')+'</kbd><p>Calibrate steering, throttle and brake travel, then assign buttons. The browser must recognise your hardware as a game controller.</p></button>'+
    (dualsense.supported?'<button id="dualsense" class="pref"><span>DualSense adaptive triggers</span><kbd>'+(dualsense.ready?(dualsense.error?'Write failed':'Connected · '+(dualsense.transport==='bluetooth'?'Bluetooth':'USB')):dsError||'Connect')+'</kbd></button>'+(dualsense.ready?'<button id="dualsenseTest" class="pref"><span>Test triggers</span><kbd>Press L2 and R2</kbd></button>':''):'')+
    '<h3>Display</h3><button id="fullscreen" class="pref"><span>Fullscreen</span><kbd>F</kbd></button>'+(installPrompt?'<button id="install" class="pref"><span>Install as an app</span>'+arrow+'</button>':'')+
    '<h3>About</h3><button id="credits" class="pref"><span>Circuit and car data</span>'+arrow+'</button></div><aside class="pref-note" id="prefNote"></aside></div>';
  const syncProfile=()=>{
    const name=presetName(drivingSettings());
    $('presetName').textContent=name==='Custom'?name:'Assists';
    for(const b of $('profiles').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.textContent===name));
  };
  for(const b of $('profiles').querySelectorAll('button'))b.onclick=()=>{
    choosePreset(b.textContent!);
    for(const [id,val] of Object.entries(drivingSettings())){($(id) as HTMLSelectElement).value=val;chips(id);}
    syncProfile();
  };
  syncProfile();
  for(const [,rows] of prefs)for(const [id,,,fallback] of rows){
    const select=$(id) as HTMLSelectElement;
    select.value=id==='sound'?(read('mute',false)?'off':'on'):read(id,fallback);
    select.onchange=()=>{
      if(id==='sound')write('mute',select.value==='off');else write(id,select.value);
      syncProfile();
    };
    chips(id);
  }
  const body=$('settingsBody').querySelector<HTMLElement>('.prefs')!,note=(target:EventTarget|null)=>{
    if(!(target instanceof Element))return;
    const row=target.closest('.pref'),description=row?.querySelector('p');
    if(!row||!description)return;
    for(const el of body.querySelectorAll('.pref'))el.classList.toggle('on',el===row);
    $('prefNote').innerHTML='<h4>'+row.firstChild!.textContent+'</h4><p>'+description.textContent+'</p>';
  };
  body.onpointerover=event=>note(event.target);
  body.addEventListener('focusin',event=>note(event.target));
  note(body.querySelector('.pref'));
  bind('credits',credits);bind('fullscreen',fullscreen);
  bind('audioLevels',()=>mixPanel({show,close,track,water:conditions[carSetup.weather].water}));
  bind('calibrateWheel',()=>calibrate({show,close,changed:()=>{
    cards();
    $('calibrateWheel').querySelector('kbd')!.textContent=wheelProfile?'Check inputs':'Calibrate';
  }}));
  if(document.getElementById('dualsenseTest'))bind('dualsenseTest',()=>dualsense.test());
  if(document.getElementById('dualsense'))bind('dualsense',async()=>{
    dsError='';
    try{await dualsense.connect();}catch(error){if(!(error instanceof Error)||error.name!=='NotFoundError')dsError='Could not open';}
    settingsView();
  });
  if(document.getElementById('install'))bind('install',async()=>{await installPrompt?.prompt();installPrompt=null;settingsView();});
}
// Chrome and Edge offer an install prompt once the offline cache is ready.
// The hosted preview's sign-in proxy refuses worker scripts, so the cache is only registered elsewhere.
let installPrompt:InstallPrompt|null=null,dsError='';
dualsense.restore();
addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event as InstallPrompt;if(view==='settings')settingsView();});
if(import.meta.env.PROD&&'serviceWorker' in navigator&&!location.hostname.endsWith('.devinapps.com'))navigator.serviceWorker.register('./sw.js').catch(()=>{});
function firstDrive(){
  show('Driver briefing','Your first drive','<div class="intro-visual"></div><p class="sheet-text">Take Verstappen’s RB21 out alone at '+safe(events[idx].city)+'. Your race engineer talks you through throttle, steering, braking and battery deployment, and the controls stay on screen.</p><div class="sheet-actions"><button class="primary" id="train" data-first>Begin first drive'+arrow+'</button><button class="secondary" id="skip">Go straight to the grid</button></div>',null,'narrow');
  bind('train',()=>{close();return launch(true);});
  bind('skip',()=>{close();return launch();});
}
bind('school',()=>{if(track)firstDrive();});
function debrief(s:Session){
  const complete=s.training?.stage===4;
  const p=padLabels(input.family);
  show('First drive',complete?'Ready for the grid':'Race briefing',
    '<ul class="lesson-list"><li><strong>Gearbox</strong><span>Automatic by default. Q / E or '+p.l1+' / '+p.r1+' on a gamepad take manual control.</span></li><li><strong>Rear wing</strong><span>Hold Space, gamepad '+p.east+' or DRS inside an eligible zone. From lap two, be within one second at detection. Listen for the tone. Brake to close it.</span></li><li><strong>Pit strategy</strong><span>T cycles compounds and B calls the crew. On gamepad use '+p.north+' then '+p.west+'. Both are also in the pause menu. Soft tyres wear fastest. Hard tyres last longest.</span></li></ul><div class="sheet-actions"><button class="primary" id="fromSchool" data-first>Enter race weekend'+arrow+'</button><button class="secondary" id="returnSchool">Back to garage</button></div>',leave,'narrow');
  bind('fromSchool',async()=>{await leave();return launch();});
  bind('returnSchool',leave);
}
const credits=()=>show('About the simulation','Circuit & car data','<p class="sheet-text">You drive Max Verstappen’s No. 1 Oracle Red Bull Racing RB21 in a 20-car field. The simulation models a 1.6-litre turbo hybrid V6, eight forward gears and an 800 kg car before fuel. The game limits engine speed to 13,350 rpm and models tyre forces, suspension travel, battery use and damage. The car, weather and rivals are approximations. <a href="https://global.honda/en/F1/machine/2025_RedBullRB21/" target="_blank" rel="noreferrer">Honda specifications ↗</a></p><p class="sheet-text">All 24 road layouts align 2025 RB21 GPS laps with geographic circuit maps. The driving line, speed trace and eight forward ratios use recorded telemetry. Elevation, sector timing and observed DRS usage come from qualifying laps, with practice traces for Baku and Las Vegas. Road width, banking, pit lanes, trackside buildings and landmarks are approximations. <a href="https://openf1.org/" target="_blank" rel="noreferrer">OpenF1 ↗</a></p><p class="sheet-text">Calendar, grids and qualifying gaps use Jolpica and OpenF1 data. Rival lap times adjust to weather and difficulty. Grands Prix score 25–18–15–12–10–8–6–4–2–1 points and the six Sprints 8–7–6–5–4–3–2–1. <a href="https://api.jolpi.ca/ergast/f1/2025.json" target="_blank" rel="noreferrer">Jolpica ↗</a></p><p class="sheet-text">Terrain uses AWS Terrain Tiles and modified Copernicus Sentinel-2 data (2025). Mapped building footprints © OpenStreetMap contributors, via OpenMapTiles and OpenFreeMap, ODbL 1.0. Circuit maps © Tomislav Bacinger. Facades, grandstands and vegetation are illustrative. Country flags by Panayiotis Lipiridis (flag-icons). <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">Map credits ↗</a></p><p class="sheet-text">Independent fan game. Not affiliated with Formula 1, the FIA, Red Bull Racing or Honda.</p>',null,'narrow');
let restoringSetup=false;
function weekend():Weekend{
  return {round:idx+1,mode,sprint:isSprint,distance:$('distance').value,difficulty:$('difficulty').value,
    grid:$('grid').value,gridSlot,qualResult,raceTyre,trialTyre,...carSetup};
}
async function applyWeekend(setup:Weekend,exact=false){
  restoringSetup=true;
  try{
    mode=['season','trial'].includes(setup.mode)?setup.mode:'gp';
    carSetup=setupFor(setup);$('weather').value=carSetup.weather;
    const {weather,tyre}=carSetup;
    raceTyre=mode==='trial'?setupFor({weather,tyre:setup.raceTyre}).tyre:tyre;
    trialTyre=mode==='trial'?tyre:setupFor({weather,tyre:setup.trialTyre??(weather==='dry'?'SOFT':undefined)}).tyre;
    const index=mode==='season'&&!exact?Math.min(23,rounds.length):setup.round-1;
    await select(index,setup.sprint?'sprint':'gp',exact?setup.sprint:undefined);
    for(const key of ['distance','difficulty','grid'] as const){
      if([...$(key).options].some(o=>o.value===setup[key]))$(key).value=setup[key];
    }
    if(isSprint)$('grid').value='race';
    if(index===setup.round-1&&isSprint===setup.sprint&&(exact||Number.isFinite(setup.qualResult))){
      if(Number.isInteger(setup.gridSlot)&&setup.gridSlot>=0&&setup.gridSlot<20){
        gridSlot=setup.gridSlot;qualResult=setup.qualResult;gridLabel();
      }
    }
    setStartLabel();
  }finally{restoringSetup=false;}
}
function storageWarning(message:string){
  $('saveWarning').textContent=message;$('saveWarning').hidden=!message;
}
let savedOwner:string|null=null;
async function refreshContinue(){
  const button=$('continueSession'),discard=$('discardSession');
  let record:SaveRecord|null|undefined;
  try{record=await loadRace();}catch{button.hidden=discard.hidden=$('saveBar').hidden=true;return;}
  savedOwner=record?.owner??null;button.hidden=discard.hidden=$('saveBar').hidden=!record;
  button.toggleAttribute('data-first',!!record);
  if(!record)return;
  try{
    const snap=validateCheckpoint(record.snapshot);
    const event=events[snap.setup.round-1],player=snap.game.cars.find(c=>c.id===DRIVER.id);
    const title=snap.cockpit.phase==='results'?'View result':snap.setup.kind==='practice'?'Resume first drive':
      snap.setup.kind==='qualify'?'Resume qualifying':snap.setup.kind==='trial'?'Resume trial':snap.setup.sprint?'Resume Sprint':'Resume race';
    button.textContent=title+' · '+event.city+' · Lap '+Math.min(snap.game.race.laps,1+player!.state.completed);
    button.title=formatTime(snap.game.race.raceTime)+' elapsed';
  }catch{button.textContent='Manage unreadable saved session';}
}
async function discardSession(owner:string){
  try{await removeRace(owner);close();}
  catch(error){
    if(error instanceof SaveConflict)close();
    else show('Browser save','Unable to discard save','<p class="sheet-text">Check the browser’s storage permissions and try again.</p>',null,'narrow');
  }finally{await refreshContinue();}
}
bind('discardSession',()=>{
  const owner=savedOwner;
  if(owner===null)return;
  show('Browser save','Discard this session?','<p class="sheet-text">This removes the saved drive. Championship results and settings are kept.</p><div class="sheet-actions"><button class="secondary" id="keepSave" data-first>Keep save</button><button class="primary" id="discard">Discard session</button></div>',null,'narrow');
  bind('keepSave',close);bind('discard',()=>discardSession(owner));
});
bind('continueSession',async()=>{
  if(loading||active)return;
  let record:SaveRecord|null|undefined;
  try{
    record=await loadRace();if(!record){await refreshContinue();return;}
    const snapshot=validateCheckpoint(record.snapshot);
    loading=true;await applyWeekend(snapshot.setup,true);loading=false;
    await launch(snapshot.setup.kind==='practice',record,record.owner);
  }catch{
    loading=false;
    show('Browser save','Saved session unavailable','<p class="sheet-text">Your saved session could not be restored. You can keep it or discard it to start again.</p><div class="sheet-actions"><button class="secondary" id="keepSave" data-first>Keep save</button><button class="primary" id="discard">Discard save</button></div>',null,'narrow');
    bind('keepSave',close);bind('discard',()=>record?discardSession(record.owner):close());
  }
});
async function leave(){
  if(active){
    const s=active;active=null;s.dispose();
    try{await s.saves.release(s);}catch{storageWarning('Unable to update browser save.');}
  }
  if($('sheet').open)$('sheet').close();dialogClose=null;
  await refreshContinue();setStartLabel();go('race');
}
function restart(s:Session){
  if(!s.active)return;
  dialogClose=null;
  $('sheet').close();
  s.restart();s.resume();
}
function paused(s:Session){
  void s.saves.save(s,true);
  const g=s.game,d=g.player;
  const item=(id:string,label:string,value='',first='')=>'<button id="'+id+'" class="menu-item"'+first+'><span>'+label+'</span><em>'+value+'</em></button>';
  const session=g.practice?'First drive':g.trial?'Time trial':g.qualifying?'Qualifying':'Lap '+Math.min(g.laps,d.completed+1)+' of '+g.laps;
  const actions=item('resume','Resume',icon('play'),' data-first')+
    (!g.qualifying?item('raceTiming','Race timing','P'+(g.order.indexOf(d)+1)+' · '+g.players.length+' drivers'):'')+
    (!g.qualifying&&!d.pit&&g.state==='race'?item('pit',d.requested?'Cancel pit call':'Box this lap',d.requested?g.nextTyre:''):'')+
    (!g.qualifying&&!d.pit?item('tyre','Next tyres',g.nextTyre):'')+
    item('biasAdjust','Front brake bias',d.bias+'%')+
    item('pausedgearbox','Gearbox',d.manual?'Manual':'Automatic')+item('pausedbrake','Braking assist',d.assists.brake?'On':'Off')+
    item('pausedline','Racing line',s.line?'On':'Off')+item('pausedfov','Field of view',lenses[s.eye.fovName])+
    item('pausedhud','HUD',displays[s.display])+item('pausedsound','Sound',s.audio.muted?'Off':'On')+item('pausedmix','Audio mix',arrow)+
    (d.speed<=.65&&!d.pit&&!d.clutchHeld?item('reverse',d.reverse?'Select first gear':'Select reverse'):'')+
    item('pausedcontrols','Controls',icon('pad'))+item('restart',g.trial?'Restart lap':'Restart session',icon('restart'))+
    item('exit',s.saves.enabled?'Save and return to garage':'Return to garage',arrow);
  const alerts=(s.padLost?'<p class="sheet-text" role="alert">Controller disconnected. Reconnect it and press a button, or use the keyboard.</p>':'')+
    ($('saveWarning').hidden?'':'<p class="sheet-text">'+safe($('saveWarning').textContent)+'</p>');
  show(g.event.city+' · '+session,'Paused',
    '<div class="pause-grid"><div class="menu">'+actions+'</div><div>'+alerts+report(g)+
    (g.practice?'':maxComparison(references[g.event.round-1],g.trial?g.ghost?.time:g.qualifying?g.previousBest??undefined:bestLap(d),g.trial?'Personal best':'Your best'))+
    '<div class="renderer">'+s.world.backend+(s.world.status?' · '+s.world.status:'')+'</div></div></div>',()=>s.resume(),'pause-sheet');
  if(document.getElementById('reverse'))bind('reverse',()=>{d.toggleReverse();close();});
  bind('resume',close);bind('exit',leave);
  if(document.getElementById('raceTiming'))bind('raceTiming',()=>raceTiming(g,show,()=>{paused(s);$('raceTiming').focus();}));
  bind('restart',()=>{
    if(g.qualifying||g.state==='grid')return restart(s);
    show(g.event.city,'Restart session?','<p class="sheet-text">Restart from the grid with this setup. Your current race progress will be replaced.</p>'+
      '<div class="sheet-actions"><button class="secondary" id="keepRace" data-first>Keep racing</button><button class="primary" id="confirmRestart">Restart'+icon('restart')+'</button></div>',
      ()=>paused(s),'narrow');
    bind('keepRace',close);bind('confirmRestart',()=>restart(s));
  });
  bind('pausedcontrols',()=>{
    show(g.event.city+' · Paused','Controls',controlsPanel(input.device),()=>paused(s),'wide');wireControls($('sheetBody'));
  });
  bind('biasAdjust',()=>{g.adjustBias();paused(s);});
  bind('pausedfov',()=>{s.cycleFov();paused(s);});
  bind('pausedhud',()=>{s.cycleHud();paused(s);});
  bind('pausedgearbox',()=>{d.manual=!d.manual;if(!d.manual)d.updateGear();write('gearbox',d.manual?'manual':'auto');paused(s);});
  bind('pausedbrake',()=>{d.assists.brake=!d.assists.brake;write('brakeAssist',d.assists.brake?'on':'off');paused(s);});
  bind('pausedline',()=>{s.line=!s.line;write('line',s.line?'on':'off');paused(s);});
  bind('pausedmix',()=>mixPanel({show,close,track:g.track,water:g.water,session:s,back:()=>paused(s)}));
  bind('pausedsound',()=>{s.audio.muted=!s.audio.muted;write('mute',s.audio.muted);paused(s);});
  if(document.getElementById('pit'))bind('pit',()=>{g.requestPit();paused(s);});
  if(document.getElementById('tyre'))bind('tyre',()=>{g.pickTyre();paused(s);});
  s.offerReplay();
}
function finish(s:Session){
  const g=s.game,e=g.event,last=g.player.lapTimes.at(-1)!;
  if(g instanceof TimeTrial){
    const result=g.saveBest(),best=personalBest(e,g.setup.weather);
    const title=g.invalid?'Lap invalid':result==='saved'?'Personal best':'Lap complete';
    const compare=g.ghost?signedTime(last-g.ghost.time)+' to your ghost':'First clean lap';
    const note=g.invalid?safe(g.invalid)+'. Stay on track and avoid contact to set a time.':
      result==='failed'?'The lap was clean, but the browser could not save your ghost.':
      result==='saved'?compare+' · Ghost saved':compare;
    show('Time trial · '+e.city+' · '+conditions[g.setup.weather].label,title,
      '<div class="lap-result"><b>'+formatTime(last)+'</b><span>'+note+'</span></div>'+sectorTimes(g)+
      maxComparison(references[e.round-1],g.invalid?undefined:last)+
      (best?'<p class="sheet-text">Best in these conditions <b>'+formatTime(best.time)+'</b></p>':'')+
      '<div class="sheet-actions"><button id="retryLap" class="primary" data-first>Try again'+icon('restart')+'</button><button id="backFromTrial" class="secondary">Return to garage</button></div>',leave,'narrow lap-sheet');
    bind('retryLap',()=>restart(s));bind('backFromTrial',close);s.offerReplay();return;
  }
  if(g.qualifying){
    const best=qualifyingBest(g),slot=best===null?e.grid.length-1:qualifyingSlot(e.grid,g.targets,best);
    gridSlot=slot??Math.max(0,e.grid.findIndex(driver=>driver.id===DRIVER.code));
    qualResult=slot===null?null:best??0;gridLabel();$('grid').value='race';setStartLabel();
    const retry=()=>{$('grid').value='qualify';setStartLabel();restart(s);};
    const start=async()=>{await leave();launch();};
    if(g.invalid){
      const note=best?'Your '+formatTime(best)+' keeps P'+(gridSlot+1)+'.':'Try another flying lap or start from the back of the grid.';
      show('Qualifying · '+e.city,'Lap deleted','<p class="sheet-text">'+safe(g.invalid)+'. '+note+'</p>'+
        sectorTimes(g)+maxComparison(references[e.round-1],best??undefined,'Your best')+'<div class="sheet-actions"><button class="primary" id="retryQualifying" data-first>Try again'+icon('restart')+'</button>'+
        '<button class="secondary" id="toRace">Start P'+(gridSlot+1)+'</button></div>',leave,'narrow lap-sheet');
      bind('retryQualifying',retry);bind('toRace',start);s.offerReplay();return;
    }
    const comparison=slot===null?'Qualifying times are unavailable. Your start uses Verstappen’s recorded grid slot.':
      'Fastest rival <b>'+formatTime(g.targetTime)+'</b>. Sector gaps compare this lap to that target. Your best valid lap sets the grid.';
    const result=best!==null&&best<last?'Best '+formatTime(best):g.targetTime?signedTime(last-g.targetTime)+' to P1 target':'';
    show('Qualifying · '+e.city,'P'+(gridSlot+1)+' on the grid','<div class="lap-result"><b>'+formatTime(last)+'</b><span>'+result+'</span></div>'+sectorTimes(g)+
      maxComparison(references[e.round-1],last)+'<p class="sheet-text">'+comparison+'</p><div class="sheet-actions"><button class="primary" id="toRace" data-first>Start '+(e.sprint?'Sprint':'Grand Prix')+arrow+'</button>'+
      '<button class="secondary" id="retryQualifying">Another lap'+icon('restart')+'</button></div>',leave,'narrow lap-sheet');
    bind('retryQualifying',retry);bind('toRace',start);s.offerReplay();return;
  }
  const rows=g.classification(),you=rows.find(r=>r.id===DRIVER.id)!;
  if(mode==='season'){
    rounds=read('championship',rounds);sprintResults=read('sprintResults',sprintResults);
  }
  s.pendingStandings=false;
  if(mode==='season'&&rounds.length===e.round-1){
    const sprint=Boolean(e.sprint);
    const updated=recordResult(sprint?sprintResults:rounds,sprint?{round:e.round,rows,sprint:true}:{round:e.round,rows});
    if(!updated)s.pendingStandings=true;
    else if(sprint)sprintResults=updated;
    else rounds=updated;
  }
  resultSheet(s,rows,you);
}
function resultSheet(s:Session,rows:Classification[],you:Classification){
  const g=s.game,e=g.event;
  const winner=rows[0],table=rows.map((r,i)=>'<tr class="'+(r.id===DRIVER.id?'you':'')+'" style="--i:'+i+'"><td>'+pad(r.position)+'</td><td>'+teamCell(r)+'</td><td>'+(teams[r.team]||'')+'</td><td>'+(r.position===1?formatTime(r.time):r.laps<winner.laps?'+'+(winner.laps-r.laps)+(winner.laps-r.laps===1?' lap':' laps'): '+'+(r.time-winner.time).toFixed(3))+(r.penalty?' (+'+r.penalty+' s)':'')+'</td><td>'+r.points+'</td></tr>').join('');
  const reset=async()=>{await leave();if(mode==='season'){select(Math.min(23,rounds.length));if(rounds.length===24)go('standings');}};
  const stat=(label:string,value:string|number)=>'<div><dt>'+label+'</dt><dd>'+value+'</dd></div>';
  let actions='<div class="sheet-actions"><button id="continue" class="primary" data-first>'+(mode==='season'&&rounds.length<24?'Next Grand Prix':'Return to garage')+arrow+'</button><button id="raceTiming" class="secondary">Race timing</button></div>';
  let dismiss:()=>void=reset;
  if(s.pendingStandings){
    const recovery=s.saves.enabled?'Resume this result from the garage to try again.':'Autosave is unavailable. Leaving will lose this result.';
    actions='<p class="sheet-text" role="alert">Standings could not be saved. Allow site storage or free disk space, then retry. '+recovery+'</p>'+
      '<div class="sheet-actions"><button class="primary" id="retryResult" data-first>Retry save</button><button class="secondary" id="leaveResult">'+(s.saves.enabled?'Return to garage':'Leave without saving')+'</button></div>';
    dismiss=s.saves.enabled?leave:()=>finish(s);
  }
  show('Chequered flag · '+e.city,'P'+you.position+' · '+DRIVER.name,finishExplanation(g,you.position)+
    '<dl class="stats">'+stat('Best lap',formatTime(bestLap(g.player)))+stat('Started','P'+(g.player.slot+1))+stat('Pit stops',g.player.stops)+stat('Points',you.points)+'</dl>'+
    maxComparison(references[e.round-1],bestLap(g.player),'Your best')+actions+
    '<table class="board"><thead><tr><th>Pos</th><th>Driver</th><th>Team</th><th>Race time</th><th>Pts</th></tr></thead><tbody>'+table+'</tbody></table>',dismiss,'wide');
  if(s.pendingStandings){bind('retryResult',()=>finish(s));bind('leaveResult',leave);}
  else{
    bind('continue',close);s.offerReplay();
    bind('raceTiming',()=>raceTiming(g,show,()=>{resultSheet(s,rows,you);$('raceTiming').focus();}));
  }
}
async function launch(practice=false,record:SaveRecord|null=null,expected?:string){
  if(loading||!track||active||!record&&!practice&&mode==='season'&&rounds.length===24)return;
  if(expected===undefined&&savedOwner!==null){
    const owner=savedOwner;
    show('Browser save','Replace saved session?','<p class="sheet-text">Starting a new session replaces your unfinished drive on this browser.</p><div class="sheet-actions"><button class="secondary" id="keepDrive" data-first>Keep saved session</button><button class="primary" id="replaceDrive">Start new session</button></div>',null,'narrow');
    bind('keepDrive',close);bind('replaceDrive',()=>{close();launch(practice,null,owner);});return;
  }
  const e=events[idx],sprint=sprints[e.round],trial=!practice&&mode==='trial';
  const qualify=record?record.snapshot.setup.kind==='qualify':!practice&&!trial&&$('grid').value==='qualify';
  $('loadTag').textContent='Round '+pad(e.round)+' / '+(practice?'First drive':trial?'Time trial':qualify?'Qualifying':isSprint?'Sprint':'Grand Prix');
  $('loadTitle').textContent=e.name;$('loadSub').textContent=e.circuit+' · '+conditions[carSetup.weather].label;$('loadMap').innerHTML=outline(e.round);
  $('loadTip').textContent=trial?'Keep the car on track and clear of the barriers to record a ghost.':
    qualify?'Keep at least one tyre on track and avoid the barriers to set a time.':
    carSetup.weather==='clearing'?'The racing line dries first. Watch for the call to switch to slicks.':
    carSetup.weather!=='dry'?'Brake early and feed in the throttle gently. DRS is disabled in the rain.':tips[e.round%tips.length];
  loading=true;$('loading').hidden=false;
  try{
    const {Session,audio}=await import('./session.ts');
    audio.muted=read('mute',false);audio.arm();
    const driving=drivingSettings();
    const event=isSprint?{...e,sprint:true,laps:sprint.laps,grid:sprint.grid.map(id=>e.grid.find(c=>c.id===id)!)}:e;
    const game=trial?new TimeTrial(track,event,carSetup):practice||qualify?new FlyingLap(track,event,{...carSetup,tyre:undefined}):
      new GrandPrix(track,event,laps(),$('difficulty').value,gridSlot,{...carSetup,manualStart:!record&&driving.starts==='clutch'});
    if(qualify){
      game.targets=qualifyingField(track,game.referencePace,references[e.round-1],$('difficulty').value,game.water);
      const targets=game.targets;
      if(targets){
        const times=event.grid.filter(c=>c.id!==DRIVER.code).map(c=>targets[c.id]).filter(Number.isFinite);
        if(times.length)game.targetTime=Math.min(...times);
      }
    }
    if(practice&&game instanceof FlyingLap)game.startPractice();
    else game.player.manual=driving.gearbox==='manual';
    game.player.assists=assistsFor(driving);
    if(record)restoreGame(game,record.snapshot.game);
    const setup:SessionSetup=record?.snapshot.setup??{...weekend(),kind:practice?'practice':trial?'trial':qualify?'qualify':'race'};
    const saves=new SessionSaves(setup,storageWarning);storageWarning('');
    active=await Session.create(game,{pause:paused,finish,briefing:debrief,
      save:(s,final)=>saves.save(s,final),
      takeover:async()=>{await leave();show('Browser save','Session continued in another tab','<p class="sheet-text">The other tab is saving this drive. Use Resume in the garage to continue it here.</p>',null,'narrow');}
    });
    active.saves=saves;active.audio=audio;active.line=driving.line==='on';
    if(record)restoreSession(active,record.snapshot);
    try{await saves.claim(active,expected??null,record?.sequence);savedOwner=saves.owner;}
    catch(error){
      if(error instanceof SaveConflict)throw error;
      storageWarning('Autosave is unavailable. Check browser storage permissions.');
    }
    if(active.phase==='results')finish(active);
    else if(active.phase==='briefing')debrief(active);
    else active.resume();
  }catch(err){console.error(err);
    if(active){active.dispose();active=null;}
    await refreshContinue();
    if(record&&!(err instanceof SaveConflict))throw err;
    if(err instanceof SaveConflict){show('Browser save','Session changed in another tab','<p class="sheet-text">Return to the garage to continue the latest save.</p>',null,'narrow');return;}
    $('race').hidden=true;$('garage').hidden=false;show('Session','Grid unavailable','<p class="sheet-text">Reload to try again, or launch using the lightweight graphics renderer.</p><a class="secondary" href="?lite=1">Use lightweight graphics</a>',null,'narrow');}
  finally{loading=false;$('loading').hidden=true;}
}
bind('start',()=>launch());
// Menus respond to arrows or W A S D, the D-pad and the left stick.
const inMenu=()=>!loading&&($('sheet').open||!$('garage').hidden);
function act(name:string){
  if(active?.playback?.command(name))return;
  const open=$('sheet').open,scope=open?$('sheet'):$('garage');
  const directions:Record<string,[number,number]>={up:[0,-1],down:[0,1],left:[-1,0],right:[1,0]};
  const turn=directions[name];
  if(turn)moveFocus(scope,...turn);
  else if(name==='ok'){if(document.activeElement instanceof HTMLElement&&scope.contains(document.activeElement))document.activeElement.click();}
  else if(name==='back'||open&&name==='start'){if(open)close();else if(view!=='race')go('race');blip('back');}
  else if(open)return;
  else if(name==='start'){if(view==='race')$(savedOwner?'continueSession':'start').click();}
  else if(name==='tabPrev'||name==='tabNext'){const names=Object.keys(views) as View[];go(names[mod(names.indexOf(view)+(name==='tabNext'?1:-1),names.length)]);blip();}
  else if(name==='controls')go('controls');
  else if(name.startsWith('circuit')&&view==='race'&&mode!=='season'){select(idx+(name==='circuitNext'?1:-1));blip();}
}
const keyAction:Record<string,string>={ArrowUp:'up',ArrowDown:'down',ArrowLeft:'left',ArrowRight:'right',KeyW:'up',KeyS:'down',KeyA:'left',KeyD:'right',KeyQ:'tabPrev',KeyE:'tabNext',Comma:'circuitPrev',Period:'circuitNext',KeyC:'controls'};
addEventListener('keydown',event=>{
  if(event.defaultPrevented||!inMenu()||event.ctrlKey||event.metaKey||event.altKey)return;
  const open=$('sheet').open,name=keyAction[event.code];
  if(name){event.preventDefault();act(name);}
  else if(event.code==='KeyF')fullscreen();
  else if(event.code==='Escape'&&!open&&view!=='race'){go('race');blip('back');}
  else if(event.code==='Enter'&&!open&&view==='race'&&document.activeElement===document.body)$('start').click();
});
addEventListener('click',event=>{if(inMenu()&&event.target instanceof Element&&event.target.closest('button,a'))blip('ok');},true);
watchGamepad(()=>inMenu()&&!($('sheet').open&&document.getElementById('wheelSetup')),act);
cards();hints();
Promise.all([json('calendar'),json('qualifying'),json('sprints'),json('outlines')]).then(async([list,q,sp,lines])=>{
  events=list;references=q;sprints=sp;outlines=lines;await refreshContinue();const setup=read<Weekend|null>('weekend',null);
  if(setup&&Number.isInteger(setup.round)&&setup.round>=1&&setup.round<=24)await applyWeekend(setup);else await select(0);go('race');
}).catch(()=>show('Garage','Season data unavailable','<p class="sheet-text">Serve the game over HTTP and reload this page.</p>',null,'narrow'));
