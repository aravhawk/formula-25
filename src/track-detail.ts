import type {CourseBox} from './scenery.ts';
import type {Circuit} from './circuit.ts';
import type {RaceEvent} from './data.ts';
import * as T from 'three';
import {Surface} from './track-mesh.ts';

function texture(w:number,h:number,paint:(ctx:CanvasRenderingContext2D)=>void){
  const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
  paint(canvas.getContext('2d')!);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;
  map.wrapS=map.wrapT=T.RepeatWrapping;map.anisotropy=4;
  return map;
}
export const boardColors=['#165747','#a63235','#9d2a37','#6c2539','#124f48','#157c83','#a63732','#9c252d',
  '#a93929','#af3236','#a92d34','#22483d','#574647','#276244','#bb5323','#1b604c',
  '#27536b','#3e427b','#36446d','#23634e','#236b54','#673c80','#6f3045','#277685'];

// Paint in metres from the edge of the kerb. The same bands continue
// around the corner as the runoff widens and the outside rail tapers in.
const markings:Record<number,string[]>={
  4:['#ba4740','#dad5c6','#ac3733'],
  6:['#19a6ac','#e4daca','#d75485'],
  19:['#c52e35','#efece6','#274c90'],
  23:['#7c2644','#efede7','#813249'],
  24:['#199aaf','#e3ede9','#168aa2']
};
export function runoffMap(asphalt:T.Texture,round:number){
  const colours=markings[round];
  if(!colours)return asphalt;
  const [inner,white,outer]=colours;
  return texture(1024,1024,c=>{
    c.scale(32,32);
    c.fillStyle='#66696a';c.fillRect(0,0,32,32);
    c.fillStyle=inner;c.fillRect(0,0,15.5,32);
    c.fillStyle=white;c.fillRect(2.5,0,10.5,32);
    c.fillStyle=outer;c.fillRect(3.8,0,7.9,32);
    c.fillStyle=white;
    if(round===19){
      for(const y of [8,24]){
        c.beginPath();
        for(let k=0;k<10;k++){
          const a=k*Math.PI/5,r=k%2?1.25:3.22;
          c.lineTo(7.75-r*Math.cos(a),y+r*Math.sin(a));
        }
        c.closePath();c.fill();
      }
    }else{
      c.globalAlpha=.45;
      for(let y=-4;y<32;y+=4){
        c.beginPath();c.moveTo(3.8,y);c.lineTo(11.7,y+3);
        c.lineTo(11.7,y+3.46);c.lineTo(3.8,y+.46);c.fill();
      }
    }
    c.globalAlpha=.65;c.globalCompositeOperation='multiply';
    for(let y=0;y<32;y+=4)for(let x=0;x<32;x+=4)c.drawImage(asphalt.image,x,y,4,4);
  });
}

export function raceBoards(parent:T.Group,event:RaceEvent){
  const map=texture(1024,128,c=>{
    const tone=boardColors[event.round-1];
    c.fillStyle=tone;c.fillRect(0,0,1024,128);
    for(let x=0;x<195;x+=34){
      c.fillStyle='rgba(255,255,255,.12)';c.beginPath();c.moveTo(x,0);c.lineTo(x+24,0);
      c.lineTo(x-38,128);c.lineTo(x-62,128);c.fill();
    }
    c.fillStyle='#faf8ee';c.font='italic bold 75px sans-serif';c.textAlign='center';
    c.fillText(event.city.toUpperCase(),532,85,690);
    c.fillStyle='rgba(0,0,0,.26)';c.fillRect(0,119,1024,9);
    c.fillStyle='#1d252b';c.fillRect(975,0,49,119);
    c.fillStyle='#f3f0e8';c.font='bold 24px monospace';c.fillText(String(event.round).padStart(2,'0'),1000,74);
  });
  return new Surface(parent,new T.MeshLambertMaterial({map,side:T.DoubleSide}));
}

export function rubberDeposits(parent:T.Group){
  const map=texture(80,256,c=>{
    let seed=19;
    const rand=()=>((seed=Math.imul(16807,seed)>>>0)/4294967296);
    for(let i=0;i<740;i++){
      const x=rand()*80,fade=Math.sin(x/80*Math.PI);
      c.fillStyle='rgba(25,24,23,'+(rand()*.45*fade)+')';
      c.fillRect(x,rand()*256,1+rand()*3,6+rand()*44);
    }
  });
  return new Surface(parent,new T.MeshBasicMaterial({map,transparent:true,depthWrite:false,opacity:.36}));
}

export function trackLighting(parent:T.Group){
  const map=texture(64,64,c=>{
    const g=c.createRadialGradient(32,32,0,32,32,32);
    for(const [t,v] of [[0,'#fffefa'],[.08,'#fff2ceee'],[.21,'#ffffe95e'],[.52,'#dfedff12'],[1,'#cedaff00']] as const)g.addColorStop(t,v);
    c.fillStyle=g;c.fillRect(0,0,64,64);
  });
  return new Surface(parent,new T.MeshBasicMaterial({map,blending:T.AdditiveBlending,transparent:true,side:T.DoubleSide,forceSinglePass:true,depthWrite:false,toneMapped:false}));
}

// Bridge, timing banner and double-row gantry lights share the simulated start.
export function startGantry(parent:T.Group,track:Circuit,box:CourseBox){
  const frame=track.at(0),left=frame.leftWall+1.1,right=frame.rightWall+1.1;
  const centre=(right-left)*.5,span=left+right+.46,event=track.event;
  const blue='#26313c',steel='#8a929a';
  for(const o of [-left,right]){
    for(const s of [-.43,.43])box(s,o,3.35,.24,6.7,.21,steel);
    for(let i=0;i<5;i++)box(0,o,1.23*i+.62,.25,.12,.98,blue);
  }
  box(0,centre,6.29,span,1.38,1.08,blue);
  for(const y of [5.52,7.02,7.49])box(0,centre,y,span,.072,.12,steel);
  for(let i=0;i<19;i++)box(0,centre+span*(i/18-.5),7.21,.054,.6,.06,steel);
  const print=texture(2048,128,c=>{
    const color=boardColors[event.round-1];
    c.fillStyle=color;c.fillRect(0,0,2048,128);c.fillStyle='#fff2';
    for(let i=0;i<2048;i+=79){c.beginPath();c.moveTo(i,-1);c.lineTo(i+46,-1);c.lineTo(i-14,129);c.lineTo(i-60,129);c.fill();}
    c.fillStyle='#111925';c.fillRect(404,0,1240,128);
    c.textAlign='center';c.fillStyle='#fff';
    c.font='italic 800 82px "Barlow Condensed",sans-serif';c.fillText(event.city.toUpperCase(),1024,92,940);
    c.font='italic 800 69px "Barlow Condensed",sans-serif';
    for(const x of [202,1846])c.fillText('FORMULA 25',x,89,339);
    c.fillStyle='#05090d';c.fillRect(0,122,2048,6);
  });
  print.anisotropy=8;
  const banner=new T.Mesh(new T.PlaneGeometry(span,1.38),new T.MeshBasicMaterial({map:print,color:0xd2d4d5}));
  banner.position.set(...track.position(-.56,centre,6.29));banner.rotation.y=-frame.yaw;parent.add(banner);
  box(0,0,5.02,3.68,1.02,.37,'#11151a');
  const geom=new T.CircleGeometry(.193,20);
  const lights=Array.from({length:5},(_,i)=>{
    const mat=new T.MeshBasicMaterial({color:0x311619,toneMapped:false});
    for(let j=0;j<2;j++){
      const m=new T.Mesh(geom,mat);
      m.position.set(...track.position(-.205,(i-2)*.70,4.79+j*.46));m.rotation.y=-frame.yaw;
      parent.add(m);
    }
    return mat;
  });
  let shown=-1;
  return (count:number)=>{
    if(count===shown)return;
    shown=count;
    lights.forEach((m,i)=>m.color.set(count>i?0xff2715:0x311619));
  };
}
