import type {Checkpoint} from './checkpoint.ts';
// The small head record is compared inside the same transaction as the payload.
// Resuming or replacing a session transfers ownership, fencing out older tabs.
export interface SaveRecord { owner:string; sequence:number; snapshot:Checkpoint }

export class SaveConflict extends Error {}
const tailKey=(owner:string)=>'formula25.v1.final.'+owner;
function encode(_key:string,value:unknown){
  if(value instanceof Set)return {type:'set',values:[...value]};
  if(value instanceof Float64Array||value instanceof Float32Array)return {type:value.constructor.name,values:[...value]};
  if(typeof value==='number'&&!Number.isFinite(value))return {type:'number',value:String(value)};
  return value;
}
function decode(_key:string,value:unknown){
  if(!value||typeof value!=='object'||!('type' in value))return value;
  if(value.type==='number'&&'value' in value)return Number(value.value);
  if(!('values' in value)||!Array.isArray(value.values))return value;
  if(value.type==='set')return new Set(value.values);
  if(value?.type==='Float64Array')return new Float64Array(value.values);
  if(value?.type==='Float32Array')return new Float32Array(value.values);
  return value;
}
export class RaceStore{
  readonly database:Pick<IDBFactory,"open">;
  readonly storage:()=>Storage;
  declare connection?:Promise<IDBDatabase>|null;
  constructor(database:Pick<IDBFactory,"open">,storage:()=>Storage){this.database=database;this.storage=storage;}
  open(){
    if(!this.connection)this.connection=new Promise<IDBDatabase>((resolve,reject)=>{
      const request=this.database.open('formula25.sessions',1);
      let blocked=false;
      request.onblocked=()=>{blocked=true;reject(Error('Another tab is blocking the save database.'));};
      request.onupgradeneeded=()=>request.result.createObjectStore('checkpoint');
      request.onerror=()=>reject(request.error);
      request.onsuccess=()=>{
        const db=request.result;
        if(blocked){db.close();return;}
        // An unexpected close invalidates the cached handle for every later autosave.
        db.onclose=()=>{this.connection=null;};
        db.onversionchange=()=>{db.close();this.connection=null;};
        resolve(db);
      };
    }).catch(error=>{this.connection=null;throw error;});
    return this.connection;
  }
  async load():Promise<SaveRecord|null>{
    const db=await this.open();
    const record=await new Promise<SaveRecord|undefined>((resolve,reject)=>{
      const req=db.transaction('checkpoint').objectStore('checkpoint').get('race');
      req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
    });
    if(!record)return null;
    const tail=this.readFinal(record.owner);
    return tail&&tail.sequence>record.sequence?tail:record;
  }
  private readFinal(owner:string){
    try{
      const tail:SaveRecord|null=JSON.parse(this.storage()?.getItem(tailKey(owner))||'null',decode);
      if(tail?.owner===owner)return tail;
    }catch{/* The committed IndexedDB snapshot still works if a final write failed. */}
  }
  finalCopy(record:SaveRecord){
    try{this.storage()?.setItem(tailKey(record.owner),JSON.stringify(record,encode));}catch{/* Regular checkpoints use IndexedDB. */}
  }
  private removeFinal(owner:string){
    try{this.storage()?.removeItem(tailKey(owner));}catch{/* Storage may be disabled. */}
  }
  async commit(expected:string|null,record:SaveRecord|null,resumeSequence?:number){
    const db=await this.open();
    await new Promise<void>((resolve,reject)=>{
      let tx:IDBTransaction;
      try{tx=db.transaction('checkpoint','readwrite',{durability:'strict'});}
      catch{tx=db.transaction('checkpoint','readwrite');}
      const store=tx.objectStore('checkpoint'),read=store.get('head');
      let conflict=false;
      read.onsuccess=()=>{
        const head:Pick<SaveRecord,"owner"|"sequence">|undefined=read.result;
        if((head?.owner??null)!==expected){
          // A late page exit can recreate a backup after takeover or discard.
          // Only the old owner's own save can leave that orphan behind.
          if(expected&&record?.owner===expected)this.removeFinal(expected);
          conflict=true;tx.abort();return;
        }
        // The previous owner can keep driving while the circuit and GPU assets load.
        if(head&&resumeSequence!==undefined&&
          (head.sequence>resumeSequence||(this.readFinal(head.owner)?.sequence??0)>resumeSequence)){
          conflict=true;tx.abort();return;
        }
        if(record){
          if(head?.owner===record.owner&&head.sequence>=record.sequence)return;
          store.put({owner:record.owner,sequence:record.sequence},'head');store.put(record,'race');
        }else{store.delete('head');store.delete('race');}
      };
      tx.oncomplete=()=>resolve();
      tx.onabort=()=>reject(conflict?new SaveConflict('This race is open in another tab.'):tx.error||Error('Save aborted.'));
    });
    if(expected&&expected!==record?.owner)this.removeFinal(expected);
  }
}
