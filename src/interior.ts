import * as T from 'three';
import type {GarageKit} from './garage-kit.ts';
import type {PlayerCar} from './field.ts';
import type {GrandPrix} from './racing.ts';
import {clamp,read} from './data.ts';
import {instruments,readings,type WheelReadings} from './instruments.ts';

function composite(kit:GarageKit,color:number){
  const mat=new T.MeshPhysicalMaterial({color,roughness:.38,metalness:.31,clearcoat:.42,clearcoatRoughness:.22});
  mat.onBeforeCompile=shader=>{
    shader.uniforms.twill={value:kit.twill};shader.uniforms.resin={value:kit.resin};
    shader.vertexShader='varying vec3 panel;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      panel=position;`);
    shader.fragmentShader='varying vec3 panel; uniform sampler2D twill,resin;\n'+shader.fragmentShader
      .replace('#include <roughnessmap_fragment>',`
        #include <roughnessmap_fragment>
        vec2 fabric=vec2(panel.x+panel.z*.38,panel.y-panel.z*.86)*31.;
        vec3 fibre=texture2D(twill,fabric).rgb;
        vec3 coat=texture2D(resin,fabric).rgb;
        roughnessFactor=coat.g;
        diffuseColor.rgb*=fibre.b*(.83+coat.r*.46);
      `).replace('#include <normal_fragment_maps>',`
        #include <normal_fragment_maps>
        vec3 a=cross(dFdy(-vViewPosition),normal),b=cross(normal,dFdx(-vViewPosition));
        vec3 s=a*dFdx(fabric.x)+b*dFdy(fabric.x),t=a*dFdx(fabric.y)+b*dFdy(fabric.y);
        float inv=inversesqrt(max(1.e-20,max(dot(s,s),dot(t,t))));
        mat3 basis=mat3(s*inv,t*inv,normal);
        vec2 slope=(fibre.rg-.5)*mix(vec2(.19,.42),vec2(.42,.19),coat.b);
        normal=normalize(basis*vec3(slope,1.));
      `);
  };
  return mat;
}

export function wheelAngle(d:PlayerCar){
  const steer=d.suspension.steerAngle;
  return 1.92*(d.directWheel?clamp(steer/.40,-1,1):Math.tanh(steer*9.2/1.92));
}

// Scale the engraved legends independently of the rapidly changing OLED.
function legends(){
  const plate=document.createElement('canvas');plate.width=1000;plate.height=740;
  const c=plate.getContext('2d')!;
  c.textAlign='center';c.textBaseline='middle';c.font='bold 21px monospace';
  for(const [i,key] of ['STRAT','ENGINE','MULTI'].entries()){
    const x=500+(i-1)*290;
    for(let step=0;step<16;step++){
      const angle=(step/15-.5)*Math.PI*1.57;
      c.fillStyle=step%4?'#acb4c0':'#ffffff';
      c.fillText(String(step+1),x+101*Math.sin(angle),575-104*Math.cos(angle));
    }
    c.fillStyle='#e9edf4';c.fillText(key,x,678);
  }
  for(const [i,key] of ['N','PIT','RAD','DRS','OT','BB'].entries()){
    const j=i%3;
    c.fillStyle='#f7f8fa';c.fillText(key,500+(i<3?-1:1)*(390+j*30),201+j*115);
  }
  const map=new T.CanvasTexture(plate);map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
  const mesh=new T.Mesh(new T.PlaneGeometry(.2,.148),new T.MeshBasicMaterial({map,transparent:true,depthWrite:false}));
  mesh.position.z=.0178;return mesh;
}

export class Interior{
  wheel=new T.Group();
  arms:T.Mesh[]=[];
  wrist=new T.Vector3();
  elbow=new T.Vector3();
  up=new T.Vector3(0,1,0);
  page=0;
  previous?:WheelReadings;
  display:T.CanvasTexture;
  screen:T.Mesh;
  constructor(chassis:T.Group,kit:GarageKit,rear:T.Texture,low:boolean){
    const carbon=low?new T.MeshStandardMaterial({color:0x262832}):composite(kit,0x272a31);
    const paint=new T.MeshPhysicalMaterial({color:0x14284b,metalness:.29,roughness:.19,clearcoat:.85,clearcoatRoughness:.14});
    const metal=new T.MeshStandardMaterial({color:0xbbc3ce,metalness:.76,roughness:.29});
    const soft=read('halo','soft')==='soft';
    const pillar=new T.MeshStandardMaterial({color:0x161921,transparent:soft,opacity:soft?.29:1,depthWrite:!soft});
    const suit=new T.MeshStandardMaterial({color:0x303a4e,roughness:.82});
    suit.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 seam;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        #include <begin_vertex>
        seam=position;
      `);
      shader.fragmentShader='varying vec3 seam;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
        float thread=fract(sin(dot(floor(seam*1500.),vec3(22.83,19.72,11.13)))*1492.);
        float rim=pow(1.-abs(dot(normal,normalize(vViewPosition))),3.);
        outgoingLight=(outgoingLight+.055*rim)*(.87+.26*thread);
        #include <opaque_fragment>
      `);
    };
    const grip=new T.MeshStandardMaterial({color:0x0d1016,roughness:.89});
    const gold=new T.MeshStandardMaterial({color:0xffbd17,metalness:.28,roughness:.32});
    const finishes:Record<string,T.Material>={carbon,paint,metal,hoop:carbon,gold,pillar,padding:grip,
      wheelCarbon:carbon,wheelMetal:metal,wheelSuit:suit,wheelGrip:grip,wheelGold:gold,
      wheelStitch:new T.MeshStandardMaterial({color:0x9ea7b8}),
      wheelPatch:new T.MeshStandardMaterial({color:0x131520}),
      wheelRed:new T.MeshStandardMaterial({color:0xee2537}),
      wheelBlue:new T.MeshStandardMaterial({color:0x00b7f4})};
    const wheel=this.wheel;
    wheel.add(legends());
    wheel.position.set(0,.742,.002);wheel.rotation.x=-.21;chassis.add(wheel);
    for(const [key,material] of Object.entries(finishes)){
      const mesh=new T.Mesh(kit.driver[key],material);
      mesh.castShadow=mesh.receiveShadow=true;
      (key.startsWith('wheel')?wheel:chassis).add(mesh);
    }
    for(const side of [-1,1]){
      const arm=new T.Mesh(new T.CylinderGeometry(.038,.062,1,24),suit);
      arm.receiveShadow=arm.castShadow=true;chassis.add(arm);this.arms.push(arm);
      const glass=new T.PlaneGeometry(.174,.062),uv=glass.attributes.uv;
      for(let i=0;i<uv.count;i++)uv.setX(i,(side>0?.18:.47)+.35*(1-uv.getX(i)));
      const mirror=new T.Mesh(glass,new T.MeshBasicMaterial({map:rear}));
      mirror.position.set(side*.468,.854,-.193);chassis.add(mirror);
    }
    const canvas=document.createElement('canvas');canvas.width=750;canvas.height=396;
    this.display=new T.CanvasTexture(canvas);this.display.colorSpace=T.SRGBColorSpace;
    this.display.generateMipmaps=false;this.display.minFilter=T.LinearFilter;
    this.screen=new T.Mesh(new T.PlaneGeometry(.125,.063),new T.MeshBasicMaterial({map:this.display,color:new T.Color(1.44,1.44,1.44)}));
    this.screen.position.set(0,.021,.018);wheel.add(this.screen);
    chassis.traverse(o=>o.layers.set(2));
  }
  update(d:PlayerCar,game:GrandPrix){
    const {wheel,wrist,elbow}=this;
    wheel.rotation.z=-wheelAngle(d);
    wheel.updateMatrix();
    for(let i=0;i<2;i++){
      const side=i?1:-1,arm=this.arms[i];
      wrist.set(side*.156,-.068,.056).applyMatrix4(wheel.matrix);
      elbow.set(side*.219,.49,.348);
      arm.position.copy(elbow).lerp(wrist,.5);
      arm.scale.y=wrist.distanceTo(elbow);
      arm.quaternion.setFromUnitVectors(this.up,wrist.sub(elbow).normalize());
    }
    const data=readings(d,game,this.page);
    if(this.previous&&data.every((value,i)=>value===this.previous![i]))return;
    this.previous=data;
    const c=(this.display.image as HTMLCanvasElement).getContext('2d')!;
    c.setTransform(3,0,0,3,-259*3,-104*3);
    c.fillStyle='#070a10';c.fillRect(259,104,250,132);
    for(let i=0;i<11;i++){
      c.fillStyle=i<5?'#153531':i<8?'#433420':'#401722';
      c.beginPath();c.arc(292+i*17.9,111,5,0,Math.PI*2);c.fill();
    }
    instruments(c,data);this.display.needsUpdate=true;
  }
}
