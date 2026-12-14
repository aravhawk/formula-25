import type {CanvasMap,CourseBox} from './scenery.ts';
import type {Circuit} from './circuit.ts';
import * as T from 'three';
import {Surface} from './track-mesh.ts';
import {PORTAL_IN,PORTAL_OUT,shelter} from './surface.ts';

// A covered gallery on the harbour side, with a continuous retaining wall
// inland. Bake the fixtures, rib shadows and light falloff into each bay.
function panels(canvasMap:CanvasMap,ceiling:boolean){
  const map=canvasMap(1024,512,c=>{
    const rect=(x:number,y:number,w:number,h:number,color:string|CanvasGradient)=>{c.fillStyle=color;c.fillRect(x,y,w,h);};
    const grad=c.createLinearGradient(0,0,ceiling?1024:0,ceiling?0:512);
    const shades=ceiling?['#242934','#666866','#393f46','#3c4046','#56575a','#24272f']:
      ['#202932','#716d65','#918e86','#807f78','#686a66','#3c4041'];
    shades.forEach((color,i)=>grad.addColorStop(i/(shades.length-1),color));
    rect(0,0,1024,512,grad);
    for(let i=0;i<1024;i+=128){
      rect(i,0,3,512,'#10162288');rect(i+3,0,2,512,'#f7e4c725');
      rect(i+8,0,12,512,'#090e1814');
    }
    for(let i=0;i<512;i+=64){
      rect(0,i,1024,1,'#15192560');
      for(let j=8;j<1024;j+=64)rect(j,i+7,3,3,'#15192370');
    }
    if(ceiling){
      rect(0,0,1024,23,'#101720d4');rect(0,6,1024,5,'#545857');
      for(const x of [98,221,406,426,578,598,803,926]){
        rect(x-1,0,11,512,'#141821cc');rect(x,0,6,512,'#50535d');rect(x,0,2,512,'#878b88');
      }
      c.save();
      for(const x of [168,512,856]){
        c.shadowColor='#fff2c8';c.shadowBlur=34;
        for(let j=0;j<2;j++)rect(x-10,58,20,379,'#fff5d8');
        c.shadowBlur=0;rect(x-2,58,4,379,'#bdc5b6');rect(x-12,244,24,5,'#434b52');
      }
      c.restore();
    }else{
      rect(0,42,1024,19,'#24272a');rect(0,58,1024,4,'#8c8b83');
      rect(0,347,1024,47,'#722f2c');rect(0,350,1024,36,'#d34b38');
      rect(0,404,1024,6,'#d7d3c6');
      rect(0,0,17,512,'#171e27b8');rect(17,0,6,512,'#cacabe77');
      for(const x of [123,644]){
        c.save();c.translate(x,128);c.scale(1.5,1);
        const glow=c.createRadialGradient(0,0,0,0,0,210);
        glow.addColorStop(0,'#fff4bf82');glow.addColorStop(1,'#ffefd500');
        rect(-210,-210,420,420,glow);c.restore();
        rect(x-54,98,109,17,'#454847');rect(x-50,102,101,9,'#fffedc');
      }
    }
  });
  map.anisotropy=8;map.wrapS=map.wrapT=T.RepeatWrapping;
  return new T.MeshBasicMaterial({map,toneMapped:false,side:T.DoubleSide});
}

export function monacoGallery(scene:T.Scene,course:T.Group,track:Circuit,canvasMap:CanvasMap,box:CourseBox,halos:Surface,sun:T.DirectionalLight,sky:T.HemisphereLight,software:boolean){
  const start=track.length*PORTAL_IN,end=track.length*PORTAL_OUT,n=48,span=(end-start)/n;
  const white=new T.Color(0xffffff);
  const ceiling=new Surface(course,panels(canvasMap,true),220);
  const wall=new Surface(course,panels(canvasMap,false),220);
  const trim=new Surface(course,new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide}),220);
  const top=5.53,edge=6.56;
  const point=(s:number,x:number,h:number)=>track.position(s,x,h);
  for(let i=0;i<n;i++){
    const s=start+i*span,t=s+span;
    const a=(x:number,h:number)=>point(s,x,h),b=(x:number,h:number)=>point(t,x,h);
    ceiling.quad(a(-edge,top),a(edge,top),b(edge,top),b(-edge,top),white);
    wall.quad(a(edge,.1),b(edge,.1),b(edge,top),a(edge,top),white);
    const open=i>=4&&i<n-2&&i%8!==0;
    if(!open)wall.quad(b(-edge,.1),a(-edge,.1),a(-edge,top),b(-edge,top),white);
    else{
      box(s,-edge-.09,2.83,.59,5.65,.76,'#8e918b');
      trim.quad(a(-edge,4.29),b(-edge,4.29),b(-edge,top),a(-edge,top),new T.Color(0x393c41));
    }
    for(const side of [-1,1]){
      const x=side*(edge-.05);
      trim.quad(a(x,5.07),b(x,5.07),b(x-.55*side,top),a(x-.55*side,top),new T.Color(0x343639));
      const l=side*4.42;
      halos.quad(a(l-.95,4.63),a(l+.95,4.63),a(l+.95,6.29),a(l-.95,6.29),white);
      if(i%4===0){
        box(s,side*6.37,1.18,.21,.37,.09,'#7c2f19');
        box(s-.07,side*6.37,1.18,.15,.18,.04,'light');
      }
    }
    if(i%6===3){
      box(s,6.3,1.72,.33,1.47,.88,'#952f26');
      box(s,6.25,2.88,.27,.45,.91,'#137758');
      box(s,6.09,2.88,.05,.13,.46,'light');
    }
  }
  for(const s of [start,end]){
    box(s,0,5.95,14.05,1.02,1.26,'#7e8284');
    box(s,0,6.47,14.25,.18,1.45,'#bebbb6');
    for(const side of [-1,1])box(s,side*6.47,2.76,.79,5.52,1.21,'#999894');
  }
  ceiling.finish();wall.finish();trim.finish();

  const direct=sun.intensity,ambient=sky.intensity;
  const pools=software?[]:Array.from({length:4},()=>{
    const light=new T.PointLight(0xffedd4,0,19,2);
    scene.add(light);return light;
  });
  return (distance:number)=>{
    const cover=shelter(track,distance);
    sun.intensity=direct*(1-cover*.93);
    sky.intensity=ambient*(1-cover*(software?.06:.43));
    if(!pools.length)return;
    const station=((distance%track.length)+track.length)%track.length;
    const base=Math.floor((station-start)/(span*2));
    for(let i=0;i<pools.length;i++){
      const k=base+i-1,s=start+(k*2+.5)*span;
      const light=pools[i];
      light.intensity=k>=0&&k<n/2?75:0;
      if(light.intensity&&light.userData.bay!==k){
        light.userData.bay=k;light.position.set(...point(s,k%2?-2.8:2.8,5.22));
      }
    }
  };
}
