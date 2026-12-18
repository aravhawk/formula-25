import type {GrandPrix} from './racing.ts';
import type {PlayerCar,RaceCar} from './field.ts';
import type {DriverView} from './driver-view.ts';
import {garageKit,type GarageKit} from './garage-kit.ts';
import {Interior} from './interior.ts';
import {surfaceY,type RoadSample} from './circuit.ts';
import {assetUrl,flag,seasonData,type BuildingFootprint} from './assets.ts';
import {HDRLoader} from 'three/addons/loaders/HDRLoader.js';
import * as T from 'three';
import {scenery,canvasMap} from './scenery.ts';
import {frontAxle,opponent,carParts,ghostShell,flashing,rainLights} from './single-seater.ts';
import {clamp,mod} from './data.ts';
import {ghostPose} from './time-trial.ts';
import {WetRoad} from './wet-road.ts';
import {conditions} from './setup.ts';
import {Reflections} from './reflections.ts';
import {Optics} from './optics.ts';
import {Plumes,rainField} from './atmosphere.ts';
import {PitCrew} from './pit-crew.ts';
import {jackHeight} from './pit-lane.ts';
import {shelter} from './surface.ts';
import {SceneSolids} from './solids.ts';
import {RearView} from './rear-view.ts';
import {createGraphics,graphicsPrefs,graphicsTier,type Tier,type GraphicsSettings} from './graphics.ts';
import {TyreMarks} from './race-effects.ts';
import {lineSpan,guideSpeed,lineColour} from './race-guide.ts';
import {WorldLite} from './world-lite.ts';
import {FramePacer,displayInterval} from './frame-pacer.ts';
// Reuse the interpolated road frame for both position and orientation.
function place(position:T.Vector3,frame:RoadSample,offset:number,height=0){
  position.set(frame.x+frame.nx*offset,surfaceY(frame,offset)+height,frame.z+frame.nz*offset);
}
interface CourseTextures {
  asphalt:T.Texture;
  grass:T.Texture;
  sky:T.Texture;
  kit:GarageKit;
  pit:T.Texture;
  crowd:T.Texture;
  concrete:T.Texture;
  guardrail:T.Texture;
  buildings:T.Texture[];
  all:T.Texture[];
}
export interface WorldMedia extends CourseTextures {
  hdr:T.Texture|null;
  land:T.Texture;
  footprints:BuildingFootprint[];
  flag:T.CanvasTexture|null;
  cpu:boolean;
}
let shared:Promise<CourseTextures>|null,hdr:Promise<T.Texture>|null;
async function textures(software:boolean){
  if(!shared){
    const loader=new T.TextureLoader();
    const files=['asphalt','grass','sky','pit-facade','grandstand','concrete','guardrail','building0','building1','building2','building3'];
    shared=Promise.all(files.map(f=>loader.loadAsync(assetUrl(f)))).then(async all=>{
      const [asphalt,grass,sky,pit,crowd,concrete,guardrail,...buildings]=all;
      for(const t of all)t.colorSpace=T.SRGBColorSpace;
      for(const t of [asphalt,grass,pit,crowd,concrete,guardrail,...buildings])t.wrapS=t.wrapT=T.RepeatWrapping;
      sky.mapping=T.EquirectangularReflectionMapping;
      return {asphalt,grass,sky,kit:await garageKit(),pit,crowd,concrete,guardrail,buildings,all};
    }).catch(e=>{shared=null;throw e;});
  }
  const media=await shared;
  if(!software&&!hdr)hdr=new HDRLoader().loadAsync('./assets/paddock.hdr').then(t=>{
    // The source panorama contains a very bright low sun. The scene already
    // supplies direct sunlight, so limit that one hotspot before convolution.
    // Otherwise even shaded carbon and slicks pick up a yellow reflection.
    const pixels=t.image.data,white=T.DataUtils.toHalfFloat(16);
    for(let k=0;k<pixels.length;k+=4){
      const value=Math.max(pixels[k],pixels[k+1],pixels[k+2]);
      if(value<=white)continue;
      const scale=16/T.DataUtils.fromHalfFloat(value);
      for(let j=k;j<k+3;j++)pixels[j]=T.DataUtils.toHalfFloat(T.DataUtils.fromHalfFloat(pixels[j])*scale);
    }
    t.mapping=T.EquirectangularReflectionMapping;return t;
  }).catch(()=>{hdr=null;return media.sky;});
  return {...media,hdr:software?null:await hdr};
}
// The Canvas renderer uses the same simulation but needs no GPU resources.
export type RaceWorld=World | (WorldLite & {
  lost?:never; cadence?:never; mirrors?:never; marks?:never; plumes?:never; status?:never;
});

export class World{
  ultra:boolean;
  game:GrandPrix;
  renderer:T.WebGLRenderer;
  media:WorldMedia;
  scene:T.Scene;
  camera:T.PerspectiveCamera;
  software:boolean;
  pacer:FramePacer;
  frames:number;
  budget:number;
  updateCourse:ReturnType<typeof scenery>;
  plumes:Plumes;
  marks:TyreMarks;
  axle:ReturnType<typeof frontAxle>;
  cars:ReturnType<typeof opponent>[];
  shadow:T.Mesh;
  line:T.InstancedMesh;
  stamp:T.Object3D;
  tint:T.Color;
  readonly backend='WebGL 2';
  declare lost?:boolean;
  declare replaying?:boolean;
  declare checking?:boolean;
  declare width:number;
  declare height:number;
  declare lineStart:number;
  declare lineWater:number;
  declare lineSpeed:number;
  declare pixels:string;
  declare mirrors?:RearView;
  declare wetRoad?:WetRoad;
  declare optics?:Optics;
  declare probe?:Reflections;
  interior:Interior;
  declare crew?:PitCrew;
  declare rain?:ReturnType<typeof rainField>;
  declare rainLights?:ReturnType<typeof rainLights>;
  declare ghost?:T.Mesh;
  declare ghostMat:T.MeshBasicMaterial;
  declare linePace:Float32Array;
  static async create(root:HTMLElement,game:GrandPrix,prefs:GraphicsSettings=graphicsPrefs()):Promise<RaceWorld>{
    const graphics=createGraphics(prefs);
    if(!graphics)return new WorldLite(root,game);
    const {renderer}=graphics,tier=graphicsTier(prefs.quality,graphics.software,matchMedia('(pointer:coarse)').matches);
    const software=tier.low;
    try{
      const id=String(game.event.round).padStart(2,'0');
      const loader=new T.TextureLoader();
      const [media,land,footprints,emblem]=await Promise.all([textures(software),loader.loadAsync(assetUrl('land-'+id)),
        seasonData(`buildings-${id}`),new T.ImageLoader().loadAsync(flag(game.event.round)).catch(()=>null)]);
      land.colorSpace=T.SRGBColorSpace;land.anisotropy=4;
      // The flag SVGs have a viewBox but no intrinsic pixel dimensions.
      const cloth=emblem&&canvasMap(384,288,c=>c.drawImage(emblem,0,0,384,288));
      if(cloth)cloth.anisotropy=4;
      const cpu=graphics.software&&software;
      for(const t of media.all)if(t.wrapS===T.RepeatWrapping)t.anisotropy=cpu?1:8;
      const world=new World(root,game,renderer,{...media,land,footprints,flag:cloth,cpu},tier);
      world.budget=tier.pixels;
      if(displayInterval&&displayInterval<.011&&!tier.ultra)world.budget=Math.min(world.budget,2.5e6);
      renderer.domElement.addEventListener('webglcontextlost',()=>{world.lost=true;},{once:true});
      return world;
    }
    catch(error){
      console.warn('Scene initialization',error instanceof Error?error.message:error);
      renderer.dispose();renderer.forceContextLoss();
      return new WorldLite(root,game);
    }
  }
  constructor(root:HTMLElement,game:GrandPrix,renderer:T.WebGLRenderer,media:WorldMedia,tier:Tier){
    const {low:software,ultra}=tier;
    this.ultra=ultra;this.game=game;this.renderer=renderer;this.media=media;root.replaceChildren(renderer.domElement);
    this.scene=new T.Scene();this.camera=new T.PerspectiveCamera(69,1,.09,3400);
    this.camera.layers.enable(1);this.camera.layers.enable(2);
    this.mirrors=new RearView(ultra,renderer.extensions.has('EXT_color_buffer_float'));this.mirrors.camera.layers.enable(1);
    renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=1.06;
    renderer.shadowMap.enabled=!software&&game.track.event.light!=='night';
    renderer.shadowMap.type=T.PCFSoftShadowMap;
    this.software=software;this.pacer=new FramePacer(media.cpu?.8:tier.floor);this.frames=0;this.budget=285000;
    game.solids=new SceneSolids();
    // Resources cover the whole forecast, including a wet restart after a dry save.
    const capacity=conditions[game.setup.weather].water;
    if(capacity&&!software)this.wetRoad=new WetRoad(capacity,game.track);
    this.updateCourse=scenery(this.scene,game.track,media,software,game.solids,ultra,capacity,this.wetRoad,!!game.drying);
    this.updateCourse.sun?.shadow.mapSize.setScalar(tier.shadow);
    if(!software&&renderer.extensions.has('EXT_color_buffer_float'))
      this.optics=new Optics(renderer,game.event,this.updateCourse.direction,tier.samples);
    if(capacity)this.rain=rainField(this.scene,capacity,software,this.optics);
    this.plumes=new Plumes(this.scene,software,this.wetRoad?.field);
    this.marks=new TyreMarks(this.scene);
    this.axle=frontAxle(media.cpu,media.kit.rotor);this.scene.add(this.axle.group);
    this.interior=new Interior(this.axle.chassis,media.kit,this.mirrors.target.texture,software);
    const shadowTex=canvasMap(128,256,c=>{
      c.scale(32,32);c.translate(2,4);
      const shade=(x:number,y:number,w:number,h:number,opacity:number)=>{
        c.save();c.translate(x,y);c.scale(w,h);
        const g=c.createRadialGradient(0,0,0,0,0,1);
        g.addColorStop(0,'rgba(4,7,12,'+opacity+')');g.addColorStop(.48,'rgba(4,7,12,'+opacity*.85+')');g.addColorStop(1,'rgba(4,7,12,0)');
        c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
      };
      shade(0,0,1.74,3.6,.92);shade(0,-2.42,1.24,.67,.76);
      for(const x of [-.81,.81])for(const y of [-1.8,1.77])shade(x,y,.51,.64,1);
    });
    const shadowMat=new T.MeshBasicMaterial({map:shadowTex,transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
    const shadowGeo=new T.PlaneGeometry(4,8).rotateX(-Math.PI/2);
    const parts=game.ai.length?carParts(software,media.cpu):null;
    const build=(c:RaceCar)=>{
      const m=opponent(c,software,parts!,media.kit.rival),shadow=new T.Mesh(shadowGeo,shadowMat);
      shadow.position.y=.029;shadow.layers.set(1);m.userData.shadow=shadow;
      this.scene.add(m,shadow);return m;
    };
    this.cars=game.ai.map(build);
    if(tier.probe&&this.optics){
      this.probe=new Reflections(tier.probe);this.probe.bind(this.axle.group);
      for(const car of this.cars)this.probe.bind(car);
    }
    if(capacity&&this.cars.length){
      this.rainLights=rainLights(this.cars.length);
      this.scene.add(this.rainLights);
    }
    this.shadow=new T.Mesh(shadowGeo,shadowMat);this.shadow.layers.set(1);this.scene.add(this.shadow);
    if(!game.qualifying)this.crew=new PitCrew(this.scene);
    if(game.trial){
      this.ghostMat=new T.MeshBasicMaterial({color:0x68edff,transparent:true,depthWrite:false,opacity:.33});
      this.ghost=new T.Mesh(ghostShell(game.player),this.ghostMat);
      this.ghost.layers.set(1);this.scene.add(this.ghost);
    }
    const pathTex=canvasMap(64,192,c=>{
      c.fillStyle='#fff';
      c.beginPath();c.moveTo(0,23);c.lineTo(32,0);c.lineTo(64,23);
      c.lineTo(64,192);c.lineTo(32,169);c.lineTo(0,192);c.fill();
    });
    this.line=new T.InstancedMesh(new T.PlaneGeometry(.4,3.6).rotateX(-Math.PI/2),new T.MeshBasicMaterial({map:pathTex,transparent:true,opacity:.72,depthWrite:false,toneMapped:false}),35);
    this.line.layers.set(1);
    this.line.frustumCulled=false;this.scene.add(this.line);this.stamp=new T.Object3D();this.tint=new T.Color();
    if(media.cpu)this.scene.traverse(o=>{
      if(!('material' in o)||!(o.material instanceof T.Material))return;
      const map='map' in o.material&&o.material.map instanceof T.Texture?o.material.map:null;
      if(map)map.anisotropy=1;
    });
  }
  // Never render more pixels than the display has, and cap very large displays.
  resize(w:number,h:number){
    this.width=w;this.height=h;this.camera.aspect=w/h;this.camera.updateProjectionMatrix();
    const ratio=Math.min(devicePixelRatio||1,this.ultra?3:2,Math.sqrt(this.budget/(w*h)))*this.pacer.scale;
    this.renderer.setDrawingBufferSize(w,h,ratio);this.pixels=Math.floor(w*ratio)+' × '+Math.floor(h*ratio);this.mirrors?.resize(w,h,ratio);
    this.wetRoad?.resize(w*ratio,h*ratio);
    this.optics?.resize(this.renderer.domElement.width,this.renderer.domElement.height);
  }
  get cadence(){return this.pacer.cadence;}
  get status(){return this.pixels+(this.pacer.measured?' · '+Math.round(1/this.pacer.mean)+' fps · p95 '+(this.pacer.p95*1000).toFixed(1)+' ms':'');}
  render(d:PlayerCar,eye:DriverView,line:boolean,dt:number){
    const {track}=this.game,cam=this.camera;
    if(!this.game.replaying&&this.pacer.add(dt))this.resize(this.width,this.height);
    const {water,dryLine=0}=this.game;
    const shade=this.updateCourse(eye,this.game.lights,d.distance,this.game.clock,dryLine,this.game);
    if(this.wetRoad){this.wetRoad.rain.value=water;this.wetRoad.dryLine.value=dryLine;}
    const cut=!this.frames||dt===0||this.replaying!==!!this.game.replaying;
    // Mirrors and shadows refresh on alternate frames, so every frame carries a similar load.
    const period=Math.max(this.software?5:2,Math.round((1/30)/this.pacer.interval)),phase=this.frames++%period;
    if(this.updateCourse.sun?.castShadow&&(cut||phase===Math.floor(period/2)))this.updateCourse.sun.shadow.needsUpdate=true;
    cam.position.set(eye.x,eye.y,eye.z);cam.rotation.set(eye.pitch,-eye.yaw,eye.roll,'YXZ');
    const fov=eye.fov+(cam.aspect<1?10:0);
    if(cam.fov!==fov||cut){cam.fov=fov;cam.updateProjectionMatrix();}
    const f=track.at(d.distance),ax=this.axle.group,cs=Math.cos(d.heading),sn=Math.sin(d.heading);
    place(ax.position,f,d.offset);ax.rotation.set(Math.atan(f.grade*cs-f.bank*sn),-f.yaw-d.heading,-Math.atan(f.bank*cs+f.grade*sn),'YXZ');
    this.axle.update(d,eye.shutter);
    this.interior.update(d,this.game);
    const shadow=this.shadow;
    shadow.position.copy(ax.position);shadow.position.y+=.025;shadow.rotation.copy(ax.rotation);
    this.crew?.update(d);
    ax.position.y+=jackHeight(d.pit);
    if(!this.game.replaying)this.marks.update(d);
    this.rain?.(this.game,d,f,eye);
    this.plumes.update(this.game,d,Math.min(.12,dt),f);
    if(this.ghost){
      const stamp=ghostPose(this.game.ghost,this.game.raceTime,track.length);
      const gap=stamp?stamp.distance-d.distance:0;
      this.ghost.visible=!!stamp&&gap>2.6&&Math.abs(gap)<350;
      if(this.ghost.visible&&stamp){
        const p=track.at(stamp.distance);
        place(this.ghost.position,p,stamp.offset);
        this.ghost.rotation.set(Math.atan(p.grade),-p.yaw-stamp.bodyYaw,-Math.atan(p.bank),'YXZ');
        this.ghostMat.opacity=.38*clamp((Math.abs(gap)-2.6)/4,0,1);
      }
    }
    const viewingForward=Math.cos(eye.yaw-f.yaw)>=0;
    const lights=this.rainLights;
    if(lights)lights.count=0;
    this.game.ai.forEach((c,i)=>{
      const mesh=this.cars[i],gap=mod(c.distance-d.distance+track.length/2,track.length)-track.length/2;
      const ahead=viewingForward?gap:-gap;
      mesh.visible=ahead>(this.mirrors?-310:-11)&&ahead<530;
      const shadow=mesh.userData.shadow;shadow.visible=mesh.visible;
      if(mesh.visible){const station=c.renderDistance??c.distance,offset=c.renderOffset??c.offset;
        const lit=flashing(c,this.game.clock,water);
        const p=track.at(station);place(mesh.position,p,offset);
        const body=Math.abs(gap)<55?mesh.userData.update(c,lit,track,p):null;
        const yaw=c.bodyYaw||0,co=Math.cos(yaw),si=Math.sin(yaw);
        mesh.rotation.set(Math.atan(p.grade*co-p.bank*si),-p.yaw-yaw,-Math.atan(p.bank*co+p.grade*si),'YXZ');
        shadow.position.copy(mesh.position);shadow.position.y+=.025;
        shadow.rotation.copy(mesh.rotation);
        mesh.position.y+=jackHeight(c.pit);
        if(lit&&water&&lights&&Math.abs(gap)<190){
          const source=body||mesh;
          source.updateWorldMatrix(true,false);
          lights.setMatrixAt(lights.count++,source.matrixWorld);
        }
      }
    });
    if(lights){
      lights.visible=lights.count>0;
      if(lights.visible)lights.instanceMatrix.needsUpdate=true;
    }
    this.line.visible=line;
    if(line){
      const start=Math.ceil(d.distance/6)*6;
      if(this.lineStart!==start||this.game.drying&&Math.abs(this.lineWater-this.game.water)>.01){
        this.lineWater=this.game.water;
        this.lineStart=start;this.linePace??=new Float32Array(this.line.count);
        let before=track.at(start-3);
        for(let i=0;i<this.line.count;i++){
          const station=start+i*6,p=track.at(station);
          const after=track.at(station+3),span=lineSpan(before,after);
          place(this.stamp.position,p,p.line,.071);
          this.stamp.rotation.set(span.pitch,-span.yaw,-Math.atan(p.bank),'YXZ');
          this.stamp.scale.z=clamp(span.length/6,.6,1.4);
          this.stamp.updateMatrix();this.line.setMatrixAt(i,this.stamp.matrix);
          this.linePace[i]=guideSpeed(this.game,station);
          before=after;
        }
        this.line.instanceMatrix.needsUpdate=true;this.lineSpeed=Infinity;
      }
      if(Math.abs(d.speed-this.lineSpeed)>.2){
        this.lineSpeed=d.speed;
        for(let i=0;i<this.line.count;i++){
          const margin=this.linePace[i]-d.speed;
          this.tint.set(lineColour(margin));
          this.line.setColorAt(i,this.tint);
        }
        this.line.instanceColor!.needsUpdate=true;
      }
    }
    this.probe?.capture(this.renderer,this.scene,ax,cut);
    if(phase===0||cut||eye.checking&&!this.checking)this.mirrors?.capture(this.renderer,this.scene,d,f,ax,this.line);
    if(this.wetRoad&&water&&(cut||phase===Math.floor(period/2))){
      this.wetRoad.capture(this.renderer,this.scene,cam,f,d.offset);
    }
    this.replaying=!!this.game.replaying;this.checking=eye.checking;
    if(this.optics)this.optics.draw(this.renderer,this.scene,cam,eye,d,shelter(track,d.distance),water?dryLine:1,cut||dt>.12);
    else this.renderer.render(this.scene,cam);
    this.mirrors?.draw(this.renderer,eye,cam.aspect);
    if(track.event.light==='night')return .53+.22*Math.cos(d.distance*Math.PI/this.updateCourse.spacing!)**2;
    const light=(track.event.light==='dusk'?.77:.94+.06*Math.sin(f.yaw+.7))*(1-.39*shade)*(1-.3*this.game.water);
    return light+(.39-light)*shelter(track,d.distance);
  }
  dispose(){
    this.updateCourse.dispose?.();
    this.media.kit.twill.dispose();this.media.kit.resin.dispose();
    this.probe?.dispose();this.optics?.dispose();
    this.updateCourse.sun?.shadow.dispose();
    this.mirrors?.dispose();
    this.wetRoad?.dispose();
    const kept=new Set(this.media.all);
    const materials=new Set<T.Material>(),geom=new Set<T.BufferGeometry>(),texturesToFree=new Set<T.Texture>();
    this.scene.traverse(o=>{
      if('geometry' in o&&o.geometry instanceof T.BufferGeometry)geom.add(o.geometry);
      if('material' in o){
        if(o.material instanceof T.Material)materials.add(o.material);
        else if(Array.isArray(o.material))for(const m of o.material)materials.add(m);
      }
      if(o instanceof T.InstancedMesh)o.dispose();
    });
    for(const m of materials){
      if('map' in m&&m.map instanceof T.Texture&&!kept.has(m.map))texturesToFree.add(m.map);
      m.dispose();
    }
    for(const g of geom)g.dispose();for(const t of texturesToFree)t.dispose();
    const sky=this.scene.background;
    if(sky instanceof T.Texture&&!kept.has(sky))sky.dispose();
    this.renderer.dispose();if(!this.lost)this.renderer.forceContextLoss();this.renderer.domElement.remove();
  }
}
