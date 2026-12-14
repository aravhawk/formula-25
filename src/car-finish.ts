import type {RaceCar} from './field.ts';
import * as T from 'three';
import {compounds,treaded,type Compound} from './setup.ts';

const teamNames={red_bull:'RED BULL',rb:'RACING BULLS',mercedes:'MERCEDES',mclaren:'McLAREN',
  aston_martin:'ASTON MARTIN',haas:'HAAS',sauber:'KICK SAUBER',alpine:'ALPINE',ferrari:'FERRARI',williams:'WILLIAMS'};

const tyres=new Map<Compound,HTMLCanvasElement>();
let slick:HTMLCanvasElement|undefined;
function tread(){
  if(slick)return slick;
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=256;
  const c=canvas.getContext('2d')!,pixels=c.createImageData(512,256);
  let state=1728;
  const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
  for(let y=0;y<256;y++)for(let x=0;x<512;x++){
    const tread=y>=78&&y<=178,shoulder=2*Math.cos(y*.26);
    const gray=(tread?35:27)+shoulder+random()*15+1.8*Math.sin(y*1.5);
    const i=(y*512+x)*4;
    pixels.data[i]=pixels.data[i+1]=gray;pixels.data[i+2]=gray+1;pixels.data[i+3]=255;
  }
  c.putImageData(pixels,0,0);
  for(let i=0;i<500;i++){
    c.fillStyle=i%3?'#0c0c0e48':'#96969748';
    c.fillRect(random()*512,80+random()*94,2+random()*17,1);
  }
  slick=canvas;return slick;
}
function tireImage(compound:Compound='MEDIUM'){
  if(tyres.has(compound))return tyres.get(compound)!;
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=512;
  const c=canvas.getContext('2d')!;c.drawImage(tread(),0,0);
  if(treaded(compound)){
    const step=compound==='WET'?16:32;
    c.lineWidth=compound==='WET'?3.4:2.3;
    for(const offset of [1.4,0]){
      c.strokeStyle=offset?'#777b7f':'#111419';
      c.beginPath();
      for(let x=-32;x<544;x+=step)for(const side of [-1,1]){
        c.moveTo(x+offset,128);c.bezierCurveTo(x+6+offset,128+side*13,x+1+offset,128+side*34,x+17+offset,128+side*55);
      }
      for(const y of [94,113,143,162]){c.moveTo(0,y+offset);c.lineTo(512,y+offset);}
      c.stroke();
    }
  }
  for(const side of [-1,1]){
    c.save();c.translate(256,128);c.scale(side,side);
    c.fillStyle=compounds[compound].color;c.fillRect(-256,-100,512,5);
    c.font='italic bold 21px sans-serif';c.textAlign='center';
    for(const x of [-194,-66,62,190])c.fillText(Math.abs(x)>100?'P ZERO':compound,x,-71,86);
    c.fillStyle='#77787e';c.fillRect(-256,-114,512,1.5);c.restore();
  }
  // Store a circumferential exposure alongside the sharp tyre. Average
  // each row in linear light so the sidewall lettering fades into a band.
  const pixels=c.getImageData(0,0,512,256),bytes=pixels.data;
  for(let y=0;y<256;y++)for(let channel=0;channel<3;channel++){
    const start=y*2048+channel,end=start+2048;
    let sum=0;
    for(let j=start;j<end;j+=4)sum+=bytes[j]*bytes[j];
    const avg=Math.sqrt(sum/512);
    for(let j=start;j<end;j+=4)bytes[j]=avg;
  }
  c.putImageData(pixels,0,256);tyres.set(compound,canvas);
  return canvas;
}
export function tireTexture(compound:Compound){
  const map=new T.CanvasTexture(tireImage(compound));map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  map.wrapS=T.RepeatWrapping;map.userData.compound=compound;
  return map;
}
export function setCompound(map:T.Texture,compound:Compound){
  if(map.userData.compound===compound)return;
  map.image=tireImage(compound);
  map.userData.compound=compound;map.needsUpdate=true;
}
export function wingDecal(driver:RaceCar,color:string){
  const canvas=document.createElement('canvas');canvas.width=512;canvas.height=80;
  const c=canvas.getContext('2d')!;
  c.fillStyle='#131820';c.fillRect(0,0,512,80);
  const light=c.createLinearGradient(0,0,0,80);
  light.addColorStop(0,'#8294a84d');light.addColorStop(.33,'#36517b18');light.addColorStop(1,'#00061062');
  c.fillStyle=light;c.fillRect(0,0,512,80);
  c.fillStyle=driver.team==='red_bull'?'#ee2439':color;c.fillRect(0,70,512,6);
  c.fillStyle='#f4f1e9';c.font='italic 750 62px "Saira", sans-serif';c.textAlign='center';
  c.fillText(driver.team==='red_bull'?'O R A C L E':teamNames[driver.team]||driver.team.toUpperCase(),256,57,480);
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  return map;
}

// Keep one draw for the body, with satin composite and clearcoated paint
// responding differently to the environment. Fade the weave before it
// reaches the sub-pixel range so a fast pass does not sparkle.
export function bodyFinish(map:T.Texture){
  const mat=new T.MeshPhysicalMaterial({map,vertexColors:true,side:T.DoubleSide,metalness:.21,
    roughness:.27,clearcoat:.54,clearcoatRoughness:.19,envMapIntensity:.59});
  mat.onBeforeCompile=shader=>{
    const vary='varying vec3 panel; varying float fabric;\n';
    shader.vertexShader=vary+'attribute float composite;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      panel=position;
      fabric=composite;
    `);
    shader.fragmentShader=vary+shader.fragmentShader.replace('#include <roughnessmap_fragment>',`
      #include <roughnessmap_fragment>
      vec2 weave=vec2(panel.x+panel.y+panel.z,panel.x-panel.y-panel.z)*235.;
      vec2 phase=fwidth(weave);
      float visible=1.-smoothstep(.19,.67,max(phase.x,phase.y));
      float twill=cos(weave.x*6.283)*sin(weave.y*6.283)*visible;
      diffuseColor.rgb*=1.+fabric*twill*.31;
      roughnessFactor+=fabric*(.19+.093*twill);
    `).replace('#include <lights_physical_fragment>',`
      #include <lights_physical_fragment>
      material.clearcoat*=1.-.85*fabric;
    `).replace('#include <opaque_fragment>',`
      outgoingLight*=.52+.48*smoothstep(.045,.42,panel.y);
      #include <opaque_fragment>
    `);
  };
  return mat;
}

const numbers:Record<string,number>={YOU:1,NOR:4,PIA:81,LEC:16,HAM:44,RUS:63,ANT:12,VER:1,TSU:22,LAW:30,HAD:6,
  ALB:23,SAI:55,ALO:14,STR:18,BEA:87,OCO:31,GAS:10,DOO:7,COL:43,HUL:27,BOR:5};
export function paintAtlas(driver:RaceCar,body:string,stripe:string){
  // The lower band is sampled by the engine cover and front endplate.
  // Keep the white gutter for all unprinted, vertex-coloured parts.
  const canvas=document.createElement('canvas');canvas.width=768;canvas.height=512;
  const c=canvas.getContext('2d')!;c.fillStyle='#fff';c.fillRect(0,0,768,512);
  const grad=c.createLinearGradient(0,0,0,255);
  const dark=driver.team==='mercedes'?'#101518':'#151a22';
  const pale=['haas','sauber'].includes(driver.team),ink=pale?'#101820':'#fffcf4';
  grad.addColorStop(0,body);grad.addColorStop(.72,driver.team==='mercedes'?dark:body);grad.addColorStop(1,dark);
  c.fillStyle=grad;c.fillRect(0,0,768,256);
  c.fillStyle=stripe;c.beginPath();c.moveTo(0,178);c.bezierCurveTo(300,198,420,87,768,36);
  c.lineTo(768,79);c.bezierCurveTo(420,108,290,228,0,189);c.fill();
  c.fillStyle='#151a22';c.beginPath();c.moveTo(0,216);c.bezierCurveTo(260,254,510,226,768,128);c.lineTo(768,256);c.lineTo(0,256);c.fill();
  c.fillStyle=ink;c.font='italic 800 62px "Saira", sans-serif';c.textAlign='center';
  c.fillText(teamNames[driver.team]||driver.team.toUpperCase(),276,141,388);
  c.font='bold 18px monospace';c.fillText(driver.id==='YOU'?'VER':driver.id,531,161);
  c.fillRect(510,166,42,3);
  c.fillStyle=body;c.fillRect(0,256,768,206);
  c.fillStyle=dark;c.beginPath();c.moveTo(0,436);c.bezierCurveTo(241,457,341,375,768,240);
  c.lineTo(768,462);c.lineTo(0,462);c.fill();
  c.lineWidth=9;c.strokeStyle=stripe;
  c.beginPath();c.moveTo(0,424);c.bezierCurveTo(241,435,341,369,768,249);c.stroke();
  c.fillStyle=ink;c.font='italic 850 92px "Saira", sans-serif';
  c.fillText(String(numbers[driver.id]||driver.slot+1),194,352,142);
  // A fine panel shut line and the row of fasteners behind the airbox.
  c.strokeStyle='#030a154d';c.lineWidth=2;
  c.beginPath();c.moveTo(69,258);c.lineTo(85,379);c.lineTo(81,459);c.stroke();
  for(let i=0;i<5;i++){
    c.fillStyle='#1919199c';c.fillRect(60+i*4,269+i*32,6,4);
    c.fillStyle='#dee7ebbd';c.fillRect(61+i*4,269+i*32,4,1.5);
  }
  const map=new T.CanvasTexture(canvas);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;return map;
}

// Each section spans a station across the wing. The closed profile curls upward
// at the tips like a 2025 ground-effect rear wing.
export function foil(span:number,chord:number,camber:number,tipRise=0){
  const positions=[],indices=[];
  const contour=[[0,0],[.15,.055],[.48,.15],[.80,.34],[1,.54],[.95,.42],[.52,.05],[.13,-.09]];
  for(let i=0;i<=12;i++){
    const u=i/6-1,bend=Math.abs(u)**3;
    for(const [v,y] of contour)positions.push(u*span/2,y*camber+tipRise*bend,(v-.5)*chord*(1-.25*bend)-bend*.045);
    if(i)for(let j=0;j<contour.length;j++){
      const a=(i-1)*contour.length+j,b=(i-1)*contour.length+(j+1)%contour.length;
      indices.push(a,b,a+contour.length,b,b+contour.length,a+contour.length);
    }
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  g.setIndex(indices);g.computeVertexNormals();return g;
}
