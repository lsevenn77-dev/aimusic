const draftPrefix='aifect-lounge-draft:';
const storeName='photos';
let database;

function filesDB(){
 return database??=new Promise((resolve,reject)=>{
  const request=indexedDB.open('aifect-lounge-drafts',1);
  request.onupgradeneeded=()=>request.result.createObjectStore(storeName);
  request.onsuccess=()=>resolve(request.result);
  request.onerror=()=>reject(request.error);
  request.onblocked=()=>reject(new Error('임시 보관함을 열지 못했습니다.'));
 }).catch(error=>{database=null;throw error;});
}

async function withFiles(mode,operation){
 const db=await filesDB();
 return new Promise((resolve,reject)=>{
  const transaction=db.transaction(storeName,mode);
  const request=operation(transaction.objectStore(storeName));
  transaction.oncomplete=()=>resolve(request.result);
  transaction.onabort=()=>reject(transaction.error);
 });
}

export const draftKey=(member,id)=>draftPrefix+member+':'+(id||'new');

export async function readDraft(key){
 let draft;
 try{draft=JSON.parse(localStorage.getItem(key)||sessionStorage.getItem(key)||'null');}catch{return null;}
 if(!draft||typeof draft!=='object')return null;
 if(!Array.isArray(draft.document?.content)||!draft.document.content.some(node=>node?.type==='image'))return draft;
 try{return {...draft,files:(await withFiles('readonly',store=>store.get(key)))||[]};}
 catch{return draft;}
}

export function saveDraft(key,value){
 localStorage.setItem(key,JSON.stringify(value));
 sessionStorage.removeItem(key);
}

export function saveDraftFiles(key,files){
 return withFiles('readwrite',store=>files.length?store.put(files,key):store.delete(key));
}

export function discardDraft(key){
 try{localStorage.removeItem(key);sessionStorage.removeItem(key);}catch{}
 void saveDraftFiles(key,[]).catch(()=>{});
}
