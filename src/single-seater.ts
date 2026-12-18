import type {GarageKit} from './garage-kit.ts';
import type {PlayerCar,RaceCar} from './field.ts';
import type {Circuit,Point3,RoadSample} from './circuit.ts';
import type {Drive} from './physics.ts';
import type {Compound} from './setup.ts';
import * as T from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {foil,tireTexture,wingDecal,paintAtlas,setCompound,bodyFinish} from './car-finish.ts';
import {colors,type Team} from './data.ts';
import {wheelTravel} from './pit-lane.ts';
import {treadVelocity,rivalRide,roadWheelAngle,type RivalRide} from './suspension.ts';

// Form the aerodynamic body from transverse sections [z, half-width, floor, crown].
function hull(sections:[number,number,number,number][]){
  const vertices=[],indices=[],sides=32;
  for(const [z,w,base,top] of sections){
    for(let i=0;i<sides;i++){
      const a=2*Math.PI*i/sides,c=Math.cos(a),s=Math.sin(a);
      vertices.push(w*Math.sign(c)*Math.pow(Math.abs(c),.77),base+(top-base)*(.5+.5*s),z);
    }
  }
  for(let j=1;j<sections.length;j++)for(let i=0;i<sides;i++){
    const a=(j-1)*sides+i,b=(j-1)*sides+(i+1)%sides;
    indices.push(a,b,a+sides,b,b+sides,a+sides);
  }
  const geom=new T.BufferGeometry();geom.setAttribute('position',new T.Float32BufferAttribute(vertices,3));geom.setIndex(indices);
  geom.computeVertexNormals();return geom;
}
const rod=(a:Point3,b:Point3,r:number)=>{
  const start=new T.Vector3(...a),v=new T.Vector3(...b).sub(start),length=v.length();
  const g=new T.CylinderGeometry(r,r,length,7);
  g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),v.normalize()));
  return g.translate(...start.addScaledVector(v,length/2).toArray());
};
// Chassis attachment (half-width, height, station) and corresponding
// upright height for each of the front suspension links.
const frontLinks=[
  [.159,.41,-.87,.39],[.088,.292,-2.05,.39],
  [.147,.23,-.96,.205],[.085,.224,-2.07,.205],
  [.129,.21,-1.16,.44],[.122,.333,-1.29,.31]
];
function tireGeometry(segments=48,front=false){
  const w=front?.156:.187;
  // UV allocation follows the casing. Half of the atlas is for the
  // contact belt and a quarter on each side is for the compound rings.
  const a=[[-1,.211,0],[-1.01,.267,.08],[-.985,.313,.145],[-.94,.341,.21],
    [-.85,.354,.265],[-.65,.358,.335],[0,.359,.5],[.65,.358,.665],[.85,.354,.735],
    [.94,.341,.79],[.985,.313,.855],[1.01,.267,.92],[1,.211,1]];
  const g=new T.LatheGeometry(a.map(([y,x])=>new T.Vector2(x,y*w)),segments).rotateZ(Math.PI/2);
  const uv=g.attributes.uv;
  for(let i=0;i<uv.count;i++)uv.setY(i,a[i%a.length][2]);
  return g;
}
// Bevel the edge of thin mouldings to catch a highlight at grazing angles.
function mould(points:[number,number][],x:number,thickness:number,bevel=.003){
  const shape=new T.Shape(points.map(([z,y])=>new T.Vector2(z,y)));
  const g=new T.ExtrudeGeometry(shape,{depth:thickness,bevelEnabled:true,
    steps:1,bevelSegments:1,bevelThickness:bevel,bevelSize:bevel});
  return g.rotateY(-Math.PI/2).translate(x+thickness/2,0,0);
}

// The over-wheel deflector steers with the upright. It stays on the car
// when a mechanic removes the tyre and never spins with the wheel face.
function deflector(side:number){
  const lip=[[.404,-.038],[.408,-.035],[.411,-.018],[.411,.018],
    [.408,.035],[.404,.038],[.401,.035],[.401,-.035],[.404,-.038]];
  const arc=new T.LatheGeometry(lip.map(p=>new T.Vector2(...p)),24,Math.PI/2-.24,1.18);
  const a=arc.rotateZ(Math.PI/2).translate(-side*.145,0,0).toNonIndexed();arc.dispose();
  const b=mould([[-.141,.099],[-.092,.214],[-.15,.377],[-.07,.399],
    [.065,.397],[.012,.314],[.021,.201],[.089,.131]],-side*.177,.009,.002);
  const g=mergeGeometries([a,b]);a.dispose();b.dispose();
  return g;
}

function endplate(side:number){
  return mould([[-2.714,.114],[-2.676,.193],[-2.511,.251],[-2.407,.316],
    [-2.294,.346],[-2.136,.321],[-2.135,.183],[-2.224,.128],[-2.437,.103]],side*.95,.022,.007);
}
function tyreMaterial(tyre:Compound,blur=0){
  const mat=new T.MeshStandardMaterial({map:tireTexture(tyre),roughness:.69,envMapIntensity:.26});
  mat.bumpMap=mat.map;
  mat.userData.blur={value:blur};
  // Rubber close to the tarmac sees very little of the sky or the HDR dome.
  mat.onBeforeCompile=shader=>{
    shader.uniforms.rotationBlur=mat.userData.blur;
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 up=normalize(vec3(0.,modelMatrix[1].y,modelMatrix[2].y));
      float height=dot(position,up);
      transformed+=up*max(0.,-.347-height);
      transformed.x*=1.+.036*(1.-smoothstep(-.35,-.27,height));
    `);
    shader.fragmentShader='uniform float rotationBlur;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 tex=vec2(vMapUv.x,.5*clamp(vMapUv.y,.004,.996));
      vec4 running=texture2D(map,tex);
      vec4 still=texture2D(map,tex+vec2(0.,.5));
      diffuseColor*=mix(still,running,rotationBlur);
    `).replace('#include <normal_fragment_maps>',`
      float contact=1.-smoothstep(.19,.26,abs(vMapUv.y-.5));
      float groove=mix(still.g,running.g,rotationBlur);
      normal=perturbNormalArb(-vViewPosition,normal,contact*vec2(dFdx(groove),dFdy(groove))*2.7,faceDirection);
    `).replace('#include <opaque_fragment>',`
      vec3 tyreNormal = inverseTransformDirection(normal,viewMatrix);
      outgoingLight *= 0.24 + 0.76 * smoothstep(-0.65,0.56,tyreNormal.y);
      #include <opaque_fragment>`);
  };
  return mat;
}
function updateRubber(mat:T.MeshStandardMaterial,d:Drive,i:number,compound:Compound,shutter:number){
  setCompound(mat.map!,compound);
  const s=d.suspension,speed=s.tread?.[i]??treadVelocity(d,s.steerAngle,i);
  mat.userData.blur.value=.94*(1-Math.exp(-Math.abs(speed)*shutter*.064));
}
export function frontAxle(cpu=false,wear?:T.Texture){
  const group=new T.Group(),chassis=new T.Group(),wheels:T.Group[]=[],arms:{start:T.Vector3;end:T.Vector3;side:number}[]=[],flaps:T.Mesh[]=[];
  group.add(chassis);
  const rubber=[tyreMaterial('MEDIUM'),tyreMaterial('MEDIUM')];
  const carbon=new T.MeshStandardMaterial({color:0x22262d,metalness:.27,roughness:.42});
  const rim=new T.MeshStandardMaterial({color:0x606368,metalness:.65,roughness:.32});
  const ventsMaterial=new T.MeshStandardMaterial({color:0x1c1918,roughness:.85,emissive:0xd6380c,emissiveIntensity:0});
  const brake=new T.MeshStandardMaterial({map:wear,roughness:.72,emissive:0xff4007,emissiveIntensity:0,side:T.DoubleSide});
  const navy=new T.MeshPhysicalMaterial({color:0x162640,clearcoat:.75,metalness:.24,roughness:.32});
  const gold=new T.MeshStandardMaterial({color:0xf2ba32,metalness:.18,roughness:.36});
  const wishbones=new T.InstancedMesh(new T.CylinderGeometry(.017,.022,1,7),carbon,12);
  wishbones.instanceMatrix.setUsage(T.DynamicDrawUsage);wishbones.frustumCulled=false;group.add(wishbones);
  for(const side of [-1,1]){
    const hub=new T.Group();hub.position.set(side*.84,.358,-1.8);group.add(hub);wheels.push(hub);
    const spin=new T.Group();hub.add(spin);
    const brow=new T.Mesh(deflector(side),carbon);brow.castShadow=brow.receiveShadow=true;
    hub.add(brow);
    const tyre=new T.Mesh(tireGeometry(cpu?36:64,true),rubber[side<0?0:1]);tyre.castShadow=tyre.receiveShadow=true;spin.add(tyre);
    const vents=[],cover=new T.Mesh(new T.CylinderGeometry(.238,.238,.318,40).rotateZ(Math.PI/2),rim);spin.add(cover);
    for(const sign of [-1,1]){
      for(let k=0;k<10;k++){
        const angle=k*Math.PI/5;
        vents.push(new T.BoxGeometry(.008,.042,.014).rotateX(-angle).translate(.161*sign,.191*Math.cos(angle),-.191*Math.sin(angle)));
      }
    }
    const disc=new T.Mesh(new T.RingGeometry(.088,.177,64).rotateY(Math.PI/2),brake);
    disc.position.x=-side*.17;spin.add(disc);
    spin.add(new T.Mesh(mergeGeometries(vents),ventsMaterial));vents.forEach(g=>g.dispose());
    for(const [x,y,z,hy] of frontLinks){
      const start=new T.Vector3(side*x,y,z),end=new T.Vector3(side*.76,hy,-1.8);
      arms.push({start,end,side});
    }
    chassis.add(new T.Mesh(endplate(side),navy));
  }
  for(let i=0;i<4;i++){
    const wing=new T.Mesh(foil(1.94,.19,.115,.04),i===2?navy:carbon);
    wing.position.set(0,.105+i*.039,-2.70+i*.11);chassis.add(wing);flaps.push(wing);
  }
  chassis.add(new T.Mesh(hull([[-2.73,.052,.175,.226],[-2.48,.105,.168,.268],[-1.64,.17,.18,.40],[-.35,.31,.16,.57]]),navy));
  chassis.add(new T.Mesh(hull([[-2.72,.036,.223,.229],[-2.48,.082,.252,.272],[-1.64,.067,.389,.403],[-.35,.054,.561,.576]]),gold));
  chassis.traverse(o=>{if(o instanceof T.Mesh)o.castShadow=o.receiveShadow=true;});
  const up=new T.Vector3(0,1,0),end=new T.Vector3(),start=new T.Vector3(),delta=new T.Vector3();
  const link=new T.Object3D();
  function update(d:PlayerCar,shutter=1){
    const s=d.suspension;
    brake.emissiveIntensity=4*Math.max(0,(s.brakeHeat-.38)*1.61)**2;
    ventsMaterial.emissiveIntensity=Math.max(0,(s.brakeHeat-.35)*1.6)**2;
    for(let i=1;i<flaps.length;i++)flaps[i].rotation.z=(d.damage||0)*.055*i;
    chassis.position.y=s.heave;chassis.rotation.set(s.pitch,0,s.roll);
    wheels.forEach((hub,i)=>{
      updateRubber(rubber[i],d,i,d.pit&&d.pit.hold>1.1?d.pit.compound:d.tyre,shutter);
      hub.children[0].position.x=(i?1:-1)*wheelTravel(d.pit,i);
      hub.position.y=.347+s.contacts[i];hub.rotation.z=(i?1:-1)*.042;hub.rotation.y=-roadWheelAngle(s.steerAngle,i);hub.children[0].rotation.x=s.rotation[i];
    });
    for(const [index,arm] of arms.entries()){
      start.copy(arm.start).applyEuler(chassis.rotation);start.y+=s.heave;
      end.copy(arm.end);end.y+=s.contacts[arm.side===1?1:0];
      delta.subVectors(end,start);
      link.position.copy(start).lerp(end,.5);link.scale.y=delta.length();
      link.quaternion.setFromUnitVectors(up,delta.normalize());
      link.updateMatrix();wishbones.setMatrixAt(index,link.matrix);
    }
    wishbones.instanceMatrix.needsUpdate=true;
  }
  return {group,update,chassis};
}
const carbon='#22242b';
function panels(detailed:boolean){
  const geo:T.BufferGeometry[]=[],tmp=new T.Color();
  function part(g:T.BufferGeometry,color:T.ColorRepresentation,finish?:'livery'|'plate'|'cover'){
    const m=g.index?g.toNonIndexed():g,pos=m.attributes.position;if(m!==g)g.dispose();
    const uv=new Float32Array(pos.count*2);
    if(finish)m.computeBoundingBox();
    for(let i=0;i<pos.count;i++){
      if(finish){
        const {min,max}=m.boundingBox!;
        const u=(pos.getZ(i)-min.z)/Math.max(.01,max.z-min.z);
        // Use the triangle's side, including at vertices on the car's centre line.
        const j=i-i%3;
        uv[2*i]=pos.getX(j)+pos.getX(j+1)+pos.getX(j+2)<0?u:1-u;
        const t=(pos.getY(i)-min.y)/Math.max(.01,max.y-min.y);
        uv[2*i+1]=finish==='livery'?.51+.48*t:.107+.38*t;
      }else{uv[2*i]=.92;uv[2*i+1]=.045;}
    }
    m.setAttribute('uv',new T.BufferAttribute(uv,2));
    if(detailed)m.setAttribute('composite',new T.BufferAttribute(new Float32Array(pos.count).fill(color===carbon?1:0),1));
    if(!m.attributes.normal)m.computeVertexNormals();
    const a=new Float32Array(m.attributes.position.count*3);tmp.set(color);
    for(let i=0;i<a.length;i+=3)tmp.toArray(a,i);
    m.setAttribute('color',new T.BufferAttribute(a,3));geo.push(m);
  }
  const box=(w:number,h:number,l:number,x:number,y:number,z:number,color:T.ColorRepresentation,angle=0)=>part(new T.BoxGeometry(w,h,l).rotateX(angle).translate(x,y,z),color);
  return {geo,part,box};
}

type CarParts=ReturnType<typeof carParts>;
type RivalModel=T.LOD & {userData:{
  shadow:T.Mesh;
  update:(car:RaceCar,lit:boolean,track:Circuit,frame:RoadSample)=>T.Mesh;
}};
// Reflect the mould and its winding together so both clearcoats face out.
function pod(source:T.BufferGeometry,side:number){
  const g=source.clone().scale(side,1,1).translate(side*.44,0,0);
  const order=g.index!;
  if(side<0)for(let i=0;i<order.count;i+=3){
    const a=order.getX(i);order.setX(i,order.getX(i+1));order.setX(i+1,a);
  }
  return g;
}
function profile(driver:RaceCar,body:string,mat:null):T.BufferGeometry;
function profile(driver:RaceCar,body:string,mat:T.Material,detailed:boolean,rival:GarageKit['rival']):{middle:T.Mesh;low:T.Mesh};
function profile(driver:RaceCar,body:string,mat:T.Material|null,detailed=false,rival?:GarageKit['rival']):T.BufferGeometry|{middle:T.Mesh;low:T.Mesh}{
  const {geo,part,box}=panels(detailed);
  part(rival?rival.shell2.clone():hull([[-2.65,.06,.16,.23],[-.61,.25,.17,.58],[.41,.36,.17,.91],[1.90,.12,.18,.38]]),body);
  box(1.45,.25,1.85,0,.31,.5,body);
  for(const side of [-1,1])for(const z of [-1.8,1.77])
    part(new T.CylinderGeometry(.355,.355,.36,10).rotateZ(Math.PI/2).translate(side*.83,.355,z),'#24262a');
  box(1.93,.085,.42,0,.18,-2.44,carbon);box(1.21,.19,.35,0,.89,2.17,body);
  box(.13,.52,.12,0,.55,2,carbon);
  const low=mat?new T.Mesh(mergeGeometries(geo),mat):null;
  if(rival){
    geo.shift()!.dispose();
    part(rival.shell1.clone(),body);
  }
  // At midfield distances retain the sidepods, helmet, halo and wing silhouette.
  // A tyre's individual vent holes and the diffuser vanes are subpixel here.
  for(const side of [-1,1]){
    part(rival?pod(rival.pod1,side):hull([[-.48,.16,.18,.48],[-.17,.29,.17,.64],[.38,.27,.17,.62],[1.45,.09,.20,.32]]).translate(side*.46,0,0),'#ffffff','livery');
    part(rod([side*.31,.65,.33],[side*.29,.92,.14],.035),carbon);
    part(rod([side*.29,.92,.14],[0,.86,-.59],.038),carbon);
    for(const z of [-1.8,1.77]){
      part(new T.CircleGeometry(.22,12).rotateY(side*Math.PI/2).translate(side*1.015,.355,z),'#515257');
      part(rod([side*.21,.30,z+.4],[side*.76,.31,z],.028),carbon);
    }
    box(.036,.29,.59,side*.952,.25,-2.4,body);
  }
  part(new T.SphereGeometry(.14,8,6).translate(0,.76,-.06),driver.slot%2?'#f9edc9':'#e8ad35');
  part(foil(1.18,.23,.19,.07).translate(0,.876,2.22),carbon);
  const shape=mergeGeometries(geo);geo.forEach(g=>g.dispose());
  return mat?{middle:new T.Mesh(shape,mat),low:low!}:shape;
}

export const ghostShell=(driver:RaceCar)=>profile(driver,'#ffffff',null);

export function opponent(driver:RaceCar,software:boolean,parts:CarParts,rival:GarageKit['rival']){
  const detailed=!software,{geo,part,box}=panels(detailed);
  const paintwork:Partial<Record<Team,string>>={alpine:'#235cbb',red_bull:'#192a48',mercedes:'#536068',williams:'#1753ac',
    haas:'#e5e7ea',mclaren:'#ff7915'};
  const body=paintwork[driver.team]||colors[driver.team]||'#919399';
  part(rival.shell0.clone(),body);
  const stripe={mclaren:'#151b20',ferrari:'#fff5d9',red_bull:'#f5ac21',mercedes:'#66d7c3',williams:'#172b56',rb:'#edecdf',haas:'#e44542',aston_martin:'#d4da58',alpine:'#ec8cbd',sauber:'#202529'}[driver.team]||'#e3eaec';
  box(1.55,.046,3,0,.125,.43,carbon);
  part(hull([[1.18,.211,.14,.48],[1.57,.179,.14,.47],[2.11,.133,.18,.4]]),carbon);
  part(hull([[-2.53,.028,.214,.266],[-1.60,.052,.343,.436],[-.58,.07,.55,.627]]),stripe);
  for(const s of [-1,1]){
    part(pod(rival.pod0,s),'#ffffff','livery');
    box(.4,.15,.075,s*.45,.48,-.37,carbon);
    part(hull([[-.30,.13,.54,.61],[.10,.19,.58,.68],[.70,.12,.50,.56],[1.25,.045,.38,.43]]).translate(s*.53,.009,0),driver.team==='red_bull'?body:stripe);
    box(.07,.09,.14,s*.48,.64,-.36,body);
    part(rod([s*.23,.53,-.39],[s*.47,.62,-.36],.014),carbon);
    for(const [x,y,z,hy] of frontLinks)part(rod([s*x,y,z],[s*.76,hy,-1.8],.017),carbon);
    if(detailed){
      part(endplate(s),'#ffffff','plate');
      part(mould([[-2.756,.112],[-2.698,.129],[-2.42,.118],[-2.234,.139],[-2.4,.096],
        [-2.685,.089]],s*.956,.068),carbon);
      part(foil(.069,.207,.077).translate(s*.979,.192,-2.423),carbon);
      part(rod([s*.81,.176,-2.57],[s*.814,.294,-2.28],.008),carbon);
    }else box(.035,.258,.55,s*.955,.23,-2.412,body);
    part(hull([[1.86,.012,.58,.90],[2.05,.022,.70,.99],[2.33,.016,.83,.99]]).translate(s*.595,0,0),body);
    for(let i=0;i<5;i++)box(.012,.13,.64,s*(.13+i*.095),.15,1.94,'#101319',-.12);
    for(let i=0;i<7;i++)box(.117,.013,.026,s*.54,.64-i*.012,.13+i*.071,carbon,-.18);
    for(const y of [.232,.39])for(const z of [1.30,2.01])
      part(rod([s*.084,y,z],[s*.77,y,1.77],.019),carbon);
    part(rod([s*.16,.22,1.41],[s*.76,.48,1.77],.015),carbon);
    box(.23,.022,1.15,s*.75,.13,.46,carbon,-.014);
    box(.149,.049,.084,s*.546,.652,-.347,body);
    box(.13,.038,.008,s*.546,.65,-.302,'#69859c');
    part(rod([s*.51,.626,-.37],[s*.56,.54,-.29],.011),carbon);
  }
  const arc=new T.CatmullRomCurve3([[-.34,.64,.34],[-.32,.91,.165],[-.29,.948,-.12],
    [-.218,.928,-.414],[-.128,.901,-.562],[0,.89,-.602],[.128,.901,-.562],
    [.218,.928,-.414],[.29,.948,-.12],[.32,.91,.165],[.34,.64,.34]].map(p=>new T.Vector3(...p)));
  part(new T.TubeGeometry(arc,detailed?84:28,.036,detailed?18:8,false),carbon);
  part(new T.CylinderGeometry(.027,.043,.315,18).scale(1,1,1.67).rotateX(-.092).translate(0,.723,-.594),carbon);
  part(new T.SphereGeometry(1,16,8).scale(.074,.034,.039).translate(0,.89,-.601),carbon);
  if(detailed){
    part(new T.SphereGeometry(1,36,18).scale(.118,.026,.117).translate(0,.607,-.58),body);
    for(const side of [-1,1]){
      for(const z of [-.606,-.541])
        part(new T.CylinderGeometry(.007,.007,.005,10).translate(side*.076,.626,z),'#747880');
      part(rod([side*.24,.66,-.5],[side*.21,.697,-.34],.016),stripe);
      part(rod([side*.22,.69,-.36],[side*.225,.725,.15],.04),carbon);
    }
    part(new T.TorusGeometry(.076,.009,7,24).scale(1.4,.87,1).translate(0,.934,.281),stripe);
    part(new T.CircleGeometry(.073,24).scale(1.4,.87,1).translate(0,.934,.282),'#0b1015');
  }
  for(let i=0;i<4;i++)part(foil(1.93,.19,.11,.032).translate(0,.11+i*.044,-2.64+i*.125),i===2?body:carbon);
  part(hull([[.286,.098,.48,.923],[.335,.14,.46,1.012],[.446,.181,.465,1.047],[.571,.176,.468,1.014],
    [.784,.153,.45,.923],[1.15,.117,.36,.76],[1.53,.093,.33,.612],[1.85,.08,.32,.56]]),'#ffffff','cover');
  part(hull([[.47,.026,1.01,1.065],[.78,.019,.87,1.043],[1.73,.009,.50,.77],[1.85,.008,.49,.54]]),body);
  if(driver.team==='red_bull'){
    part(hull([[.30,.127,.82,.96],[.45,.186,.81,1.059],[.78,.127,.78,.969],[1.31,.083,.61,.759]]),'#ea263d');
    part(hull([[.29,.123,.82,.96],[.45,.184,.86,1.07],[.72,.128,.88,.99]]),stripe);
    part(hull([[-2.7,.02,.19,.22],[-2.51,.113,.18,.274],[-2.24,.125,.205,.318]]),stripe);
    part(hull([[-2.25,.125,.202,.324],[-1.85,.15,.23,.406],[-1.53,.132,.29,.425]]),'#da2136');
  }
  box(.24,.136,.057,0,.925,.314,carbon);
  const helmet=new T.SphereGeometry(.144,detailed?28:16,detailed?18:12).scale(.88,1.04,1);
  const paint:Record<string,string>={NOR:'#dbf249',PIA:'#fa6726',HAM:'#ffd737',LEC:'#e22c35',TSU:'#fbfaf4',RUS:'#79bce7'};
  part(helmet.translate(0,.771,-.06),paint[driver.id]||(driver.slot%2?'#e9eced':'#e8ad35'));
  part(new T.SphereGeometry(.143,18,12).scale(.91,.45,1).translate(0,.784,-.082),'#10202f');
  for(const y of [.732,.832,.858])part(new T.TorusGeometry(y>.84?.118:.134,.009,5,24)
    .rotateX(Math.PI/2).scale(.886,1,1.01).translate(0,y,-.06),y===.832?carbon:stripe);
  if(detailed){
    for(const side of [-1,1]){
      part(rod([side*.043,.91,-.04],[side*.118,.837,-.04],.009),body);
      part(new T.CylinderGeometry(.016,.016,.007,12).rotateZ(Math.PI/2).translate(side*.13,.787,-.065),'#959ca5');
    }
    part(new T.SphereGeometry(1,24,8).scale(.103,.008,.041).translate(0,.867,.054),carbon);
    part(new T.SphereGeometry(1,24,8).scale(.12,.012,.065).translate(0,.835,-.129),body);
  }
  box(.86,.13,.38,0,.26,2.04,carbon,-.19);
  box(.14,.52,.10,0,.56,2.01,carbon,-.25);
  part(foil(1.19,.43,.26,.11).translate(0,.75,2.05),body);
  part(foil(.88,.23,.17,.055).translate(0,.49,1.98),carbon);
  const exhaust=new T.CylinderGeometry(.073,.080,.23,16,1,true).rotateX(Math.PI/2);
  part(exhaust.translate(0,.49,2.04),'#6e625a');
  part(new T.CircleGeometry(.064,16).translate(0,.49,2.15),'#16171a');
  box(.115,.16,.075,0,.32,2.24,'#4c1116');
  for(const side of [-1,1]){
    box(.024,.145,.03,side*.584,.897,2.346,'#640f14');
    part(rod([side*.064,.38,1.99],[side*.152,.78,2.05],.025),carbon);
    part(foil(.46,.13,.08,.026).translate(side*.48,.33,2.12),'#101319');
  }
  box(.062,.052,.125,0,1.052,.50,carbon);
  box(.398,.046,.074,0,1.085,.50,driver.slot%2?'#f4d64a':carbon);
  if(detailed)part(rival.diffuser.clone(),carbon);
  const map=paintAtlas(driver,body,stripe);
  const mat=detailed?bodyFinish(map):new T.MeshPhongMaterial({map,vertexColors:true,shininess:30,specular:0x393939,side:T.DoubleSide});
  const merged=mergeGeometries(geo);geo.forEach(g=>g.dispose());
  const high=new T.Mesh(merged,mat);high.castShadow=true;high.receiveShadow=true;
  const flap=new T.Group();flap.position.set(0,.876,2.22);high.add(flap);
  flap.add(new T.Mesh(parts.flap,parts.carbon));
  const decal=new T.Mesh(parts.plate,parts.decal(driver,body));
  decal.receiveShadow=true;
  decal.rotation.x=-.57;decal.position.set(0,.073,.132);flap.add(decal);
  const rig=new T.Group(),ride:RivalRide={contacts:[0,0,0,0],steer:[0,0],pitch:0,roll:0,heave:0};
  rig.add(high);
  const wheels=runningGear(rig,high,driver,parts);
  const lod=new T.LOD() as RivalModel;lod.addLevel(rig,0);
  const {middle,low}=profile(driver,body,mat,detailed,rival);
  middle.castShadow=true;lod.addLevel(middle,software?23:36,.12);lod.addLevel(low,software?65:105,.12);
  lod.userData.update=(car:RaceCar,lit:boolean,track:Circuit,frame:RoadSample)=>{
    rivalRide(track,car,frame,ride);
    high.rotation.set(ride.pitch,0,ride.roll);
    high.position.y=ride.heave;
    flap.rotation.x=-.56*(car.wingOpen||0);
    wheels(car,lit,ride);
    return high;
  };
  return lod;
}

// Only the near LOD needs articulated wheels. Merge the vent slots,
// wheel face, retaining nut and rim lip into a single draw per corner.
function wheelFace(cpu:boolean){
  const parts:T.BufferGeometry[]=[];
  const piece=(g:T.BufferGeometry,color:T.ColorRepresentation)=>{
    const mesh=g.index?g.toNonIndexed():g;
    if(g!==mesh)g.dispose();
    const array=new Float32Array(mesh.attributes.position.count*3),tint=new T.Color(color);
    for(let i=0;i<array.length;i+=3)tint.toArray(array,i);
    mesh.setAttribute('color',new T.BufferAttribute(array,3));parts.push(mesh);
  };
  piece(new T.CylinderGeometry(.23,.23,.32,cpu?16:36).rotateZ(Math.PI/2),0x22242a);
  for(const side of [-1,1]){
    if(cpu){
      piece(new T.RingGeometry(.201,.222,16).rotateY(side*Math.PI/2).translate(side*.161,0,0),0x676b6e);
      piece(new T.CircleGeometry(.051,8).rotateY(side*Math.PI/2).translate(side*.162,0,0),0x8d8478);
      continue;
    }
    piece(new T.TorusGeometry(.215,.008,6,40).rotateY(Math.PI/2).translate(side*.159,0,0),0x676b6e);
    piece(new T.CylinderGeometry(.052,.049,.015,8).rotateZ(Math.PI/2).translate(side*.165,0,0),0x8d8478);
    piece(new T.CylinderGeometry(.027,.027,.016,12).rotateZ(Math.PI/2).translate(side*.167,0,0),0x141419);
    for(let i=0;i<14;i++){
      const angle=i*Math.PI/7;
      piece(new T.BoxGeometry(.006,.053,.018).translate(side*.161,.168,0).rotateX(angle),0x080a0c);
    }
  }
  const result=mergeGeometries(parts);parts.forEach(g=>g.dispose());return result;
}
// One set per world. The four corners still steer and spin independently.
export function carParts(software:boolean,cpu=false){
  const compounds=new Map<string,T.MeshStandardMaterial>(),teams=new Map<Team,T.MeshStandardMaterial>(),segments=software?24:48,leds:T.BufferGeometry[]=[];
  for(const side of [-1,1]){
    for(let i=0;i<5;i++)leds.push(new T.BoxGeometry(.019,.017,.01).translate(side*.584,.85+i*.024,2.369));
  }
  for(const x of [-.034,0,.034])for(let j=0;j<5;j++)leds.push(new T.BoxGeometry(.024,.017,.008).translate(x,.264+j*.028,2.283));
  const lamp=mergeGeometries(leds);leds.forEach(g=>g.dispose());
  return {
    front:tireGeometry(segments,true),rear:tireGeometry(segments),disc:wheelFace(cpu),
    deflectors:cpu?null:[deflector(-1),deflector(1)],
    rim:new T.MeshStandardMaterial({vertexColors:true,roughness:.46,metalness:.55,envMapIntensity:.23}),
    lamp,led:new T.MeshBasicMaterial({color:new T.Color(0xff200c).multiplyScalar(4.6),toneMapped:false}),
    flap:foil(1.18,.23,.19,.07),plate:new T.PlaneGeometry(1.15,.157),
    carbon:new T.MeshStandardMaterial({color:0x131821,roughness:.43,side:T.DoubleSide}),
    tyre(compound:Compound,speed=0){
      const blur=speed<6?0:speed<23?.54:.91,key=compound+blur;
      if(!compounds.has(key))compounds.set(key,tyreMaterial(compound,blur));
      return compounds.get(key)!;
    },
    decal(driver:RaceCar,body:string){
      if(!teams.has(driver.team)){
        const map=wingDecal(driver,body);
        teams.set(driver.team,new T.MeshStandardMaterial({map,emissiveMap:map,emissive:0x7a7f85,roughness:.4,side:T.DoubleSide}));
      }
      return teams.get(driver.team)!;
    }
  };
}
function runningGear(parent:T.Group,body:T.Mesh,driver:RaceCar,parts:CarParts){
  const {front,rear,disc,rim}=parts;
  const wheels:{tyre:T.Mesh<T.BufferGeometry,T.MeshStandardMaterial>;steering:T.Group}[]=[];
  for(let i=0;i<4;i++){
    const material=parts.tyre(driver.tyre);
    const steering=new T.Group(),tyre=new T.Mesh(i<2?front:rear,material);
    steering.position.set((i%2?1:-1)*(i<2?.84:.81),.347,i<2?-1.8:1.77);
    tyre.castShadow=tyre.receiveShadow=true;
    const hub=new T.Mesh(disc,rim);if(i>1)hub.scale.x=1.17;
    if(i<2&&parts.deflectors){
      const brow=new T.Mesh(parts.deflectors[i],parts.carbon);brow.castShadow=brow.receiveShadow=true;
      steering.add(brow);
    }
    tyre.add(hub);steering.add(tyre);parent.add(steering);wheels.push({tyre,steering});
  }
  const lamp=new T.Mesh(parts.lamp,parts.led);body.add(lamp);
  return (car:RaceCar,lit:boolean,ride:RivalRide)=>{
    const compound=car.pit&&car.pit.hold>1.1?car.pit.compound:car.tyre;
    for(let i=0;i<4;i++){
      const {steering,tyre}=wheels[i];
      tyre.material=parts.tyre(compound,car.speed);
      tyre.position.x=(i%2?1:-1)*wheelTravel(car.pit,i);
      steering.position.y=.347+ride.contacts[i];
      steering.rotation.y=i<2?-ride.steer[i]:0;
      tyre.rotation.x=-(car.renderDistance??car.distance)/.359;
    }
    lamp.visible=lit;
  };
}

export const flashing=(car:RaceCar,time:number,water:number)=>
  (water>0||(car.harvestKW??0)>45||(car.longitudinalG??0)<-1.2)&&((time*4+car.slot*.18)%1)<.62;

// The individual diodes disappear below pixel size well before the next
// braking board. Add the light they scatter in the spray, independent of
// the car's mesh detail. All three rear lights on the field share a draw.
export function rainLights(count:number){
  const geometry=new T.BufferGeometry(),centres=[],uv=[],indices=[];
  for(const side of [-1,0,1]){
    const idx=centres.length/3;
    for(const [u,v] of [[-1,-1],[1,-1],[1,1],[-1,1]]){
      centres.push(.584*side,side?.898:.32,side?2.38:2.299);
      uv.push(u,v);
    }
    indices.push(idx,idx+1,idx+2,idx,idx+2,idx+3);
  }
  geometry.setAttribute('position',new T.Float32BufferAttribute(centres,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);
  const material=new T.ShaderMaterial({transparent:true,depthWrite:false,blending:T.AdditiveBlending,
    vertexShader:`
      varying vec2 coord;
      varying float power,distant;
      void main(){
        mat4 pose=modelViewMatrix*instanceMatrix;
        vec4 p=pose*vec4(position,1.);
        float z=-p.z;
        coord=uv;
        float middle=1.-step(.1,abs(position.x));
        distant=smoothstep(6.,29.,z);
        power=smoothstep(.16,.75,dot(-normalize(p.xyz),pose[2].xyz))*
              (1.-smoothstep(105.,180.,z))*(.61+.39*middle);
        vec2 spread=mix(vec2(.111,.205),vec2(.24),middle);
        p.xy+=coord*(spread+max(0.,z-8.)*.006);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 coord;
      varying float power,distant;
      void main(){
        float r=dot(coord,coord);
        float glow=exp(-5.*r)*.65+exp(-39.*r)*distant*4.;
        gl_FragColor=vec4(vec3(1.,.022,.006)*glow,power);
        #include <colorspace_fragment>
      }`});
  const lights=new T.InstancedMesh(geometry,material,count);
  lights.frustumCulled=false;lights.renderOrder=4;
  lights.instanceMatrix.setUsage(T.DynamicDrawUsage);
  return lights;
}
