import type {Session} from './session.ts';
import {captureSession,type SessionSetup} from './checkpoint.ts';
import {RaceStore,SaveConflict,type SaveRecord} from './save-store.ts';

const store=new RaceStore({open:(...args)=>indexedDB.open(...args)},()=>localStorage);
export const loadRace=()=>store.load();
export const removeRace=(owner:string)=>store.commit(owner,null);

// Forced saves also keep a synchronous page-exit copy. Ordinary driving uses
// asynchronous IDB transactions and never queues a backlog behind a slow disk.
export class SessionSaves{
  readonly setup:SessionSetup;
  readonly onWarning:(message:string)=>void;
  sequence=0;
  owner:string;
  enabled=false;
  busy=0;
  constructor(setup:SessionSetup,onWarning:(message:string)=>void){
    this.setup=setup;this.onWarning=onWarning;
    this.owner=Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
  }
  record(session:Session):SaveRecord{
    return {owner:this.owner,sequence:++this.sequence,
      snapshot:structuredClone(captureSession(session,this.setup))};
  }
  async claim(session:Session,expected:string|null,resumeSequence?:number){
    await store.commit(expected,this.record(session),resumeSequence);this.enabled=true;
  }
  async save(session:Session,final?:boolean){
    if(!this.enabled||!final&&this.busy)return;
    this.busy++;
    try{
      const record=this.record(session);
      if(final)store.finalCopy(record);
      await store.commit(this.owner,record);this.onWarning('');
    }
    catch(error){
      if(error instanceof SaveConflict){
        this.enabled=false;
        if(session.active)session.hooks.takeover();
      }else this.onWarning('Browser storage is unavailable. Your latest progress may be lost.');
    }finally{this.busy--;}
  }
  async release(session:Session){
    if(!this.enabled)return;
    const complete=session.phase!=='driving'&&!session.pendingStandings;
    if(!complete)await this.save(session,true);
    this.enabled=false;
    if(complete){
      try{await removeRace(this.owner);}catch(error){if(!(error instanceof SaveConflict))throw error;}
    }
  }
}
