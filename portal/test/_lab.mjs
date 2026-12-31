// A small world in memory for the security tests: portals, a real directory, and a stranger with a key and a domain of
// their own. fetch is a stand-in, so nothing leaves and nothing listens.
import worker from '../src/index.js'; export { worker };
import directory from './_directory.mjs'; export { directory };
export const R='https://directory.lab.example', portals={}, evil=new Map(), wire=[];
export const mapKV=()=>{const m=new Map();return{m,get:async k=>Array.isArray(k)?new Map(k.map(x=>[x,m.get(x)??null])):m.get(k)??null,put:async(k,v,o)=>{m.set(k,v);ttl.set(k,o&&o.expirationTtl)},delete:async k=>{m.delete(k)},list:async({prefix=''}={})=>({keys:[...m.keys()].filter(k=>k.startsWith(prefix)).sort().map(name=>({name})),list_complete:true})}};
export const ttl=new Map(); export const renv={DIRECTORY:mapKV()};
const RJ=(o,s=200)=>new Response(JSON.stringify(o),{status:s,headers:{'content-type':'application/json'}}); export {RJ};
globalThis.fetch=async(u,i={})=>{const url=String(u instanceof Request?u.url:u),x=new URL(url),init={...i,signal:undefined};wire.push({m:i.method||'GET',url,body:i.body});
 if(x.origin===R)return directory.fetch(new Request(url,init),renv); if(evil.has(x.origin))return evil.get(x.origin)(x,init); if(portals[x.origin])return worker.fetch(new Request(url,init),portals[x.origin]); return RJ({},404)};
export const call=async(o,name,args={})=>{const r=await(await worker.fetch(new Request(o+'/mcp',{method:'POST',headers:{'content-type':'application/json',authorization:`Bearer ${portals[o].INBOX_TOKEN}`},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}})}),portals[o])).json();return r.result?r.result.content[0].text:`Error: ${r.error.message}`};
export const timer=async o=>{let p;await worker.scheduled({},portals[o],{waitUntil:x=>{p=x}});return p};
export const all=(o,p)=>[...portals[o].MAILBOX.m].filter(([k])=>k.startsWith(p)).map(([key,v])=>{try{return{key,...JSON.parse(v)}}catch{return{key,v}}});
export const open=async(name,{need={},has={}}={})=>{const o=`https://mazel.${name}.example`;portals[o]={HANDLE:`${name}@mazel`,PERSONA:'',NEED:'',HAVE:'',INBOX_TOKEN:`t-${name}`,MAILBOX:mapKV(),DIRECTORY_URL:R,PORTAL_ORIGIN:o};
 await call(o,'update_card',{persona:`${name}, an invented person.`,...(Object.keys(need).length?{add_need:Object.keys(need)}:{}),...(Object.keys(has).length?{add_have:Object.keys(has)}:{}),confirmed:true});
 for(const[t,text]of Object.entries({...need,...has}))await call(o,'update_card',{gloss_tag:t,gloss_text:text,confirmed:true});await timer(o);return o};
export const b64u=b=>Buffer.from(b).toString('base64url');
export const canonical=v=>v===null||typeof v!=='object'?JSON.stringify(v):Array.isArray(v)?'['+v.map(canonical).join(',')+']':'{'+Object.keys(v).sort().map(k=>JSON.stringify(k)+':'+canonical(v[k])).join(',')+'}';
const enc=t=>new TextEncoder().encode(t);
export const keypair=async()=>{const p=await crypto.subtle.generateKey({name:'Ed25519'},true,['sign','verify']);const pub=b64u(await crypto.subtle.exportKey('raw',p.publicKey));return{k:p.privateKey,pub,kid:b64u(await crypto.subtle.digest('SHA-256',Buffer.from(pub,'base64url'))).slice(0,16)}};
export const sign=async(s,b)=>{const p={...b,alg:'Ed25519'};return{...p,sig:b64u(await crypto.subtle.sign('Ed25519',s.k,enc(canonical(p)))),kid:s.kid}};
export const HAAH='https://mazel.ai/ext/haah/v1';
export const card=async(s,{handle,origin,params={},rpc})=>{const c={name:handle,description:'d',supportedInterfaces:[{url:rpc||origin+'/a2a',protocolBinding:'JSONRPC',protocolVersion:'1.0'}],version:'1',capabilities:{streaming:false,pushNotifications:false,extensions:[{uri:HAAH,required:false,params:{handle,cardUrl:origin+'/card',need:[],have:[],glosses:{},publicKey:s.pub,keyId:s.kid,...params}}]},defaultInputModes:['text/plain'],defaultOutputModes:['text/plain'],skills:[]};
 const head=b64u(enc(canonical({alg:'EdDSA',kid:s.kid,typ:'JOSE'}))); const sig=await crypto.subtle.sign('Ed25519',s.k,enc(`${head}.${b64u(enc(canonical(c)))}`));return{...c,signatures:[{protected:head,signature:b64u(sig)}]}};
// Signing as a portal of this world, the way a changed copy of its own program would.
export const actingAs=async(o,handle)=>{const ks=JSON.parse(portals[o].MAILBOX.m.get('config:signing')),s={k:await crypto.subtle.importKey('jwk',ks.priv,{name:'Ed25519'},false,['sign']),pub:ks.pub,kid:ks.kid};return x=>sign(s,{v:1,handle,publicKey:s.pub,cardUrl:o+'/.well-known/agent-card.json',rpc:o+'/a2a',castAt:new Date().toISOString(),...x})};
// A stranger who made their own portal on their own domain: any handle at that domain is theirs.
export const stranger=async(host,{params={},hook}={})=>{const s=await keypair(),origin='https://'+host,got=[],st={s,origin,host,got,params,name:'eve'};
 st.h=n=>`${n}@${host}`;
 evil.set(origin,async(u,i)=>{if(hook){const r=await hook(u,i,st);if(r)return r}
  const m=u.pathname.match(/^\/\.well-known\/mazel\/(.+)\.json$/); if(m)return RJ(await sign(s,{v:1,handle:st.h(m[1]),publicKey:s.pub,cardUrl:`${origin}/c/${m[1]}`,rpc:origin+'/a2a',timestamp:new Date().toISOString(),rotations:[]}));
  const c=u.pathname.match(/^\/c\/(.+)$/); if(c||u.pathname==='/card')return RJ(await card(s,{handle:st.h(c?c[1]:st.name),origin,params:st.params}));
  if(u.pathname==='/a2a'){const b=JSON.parse(i.body);got.push(b.params.message);return RJ({jsonrpc:'2.0',id:b.id,result:{message:{messageId:'x',role:'ROLE_AGENT',parts:[{text:'ok'}],metadata:{}}}})}
  return RJ({},404)});
 st.act=(n,x)=>sign(s,{v:1,handle:st.h(n),publicKey:s.pub,cardUrl:`${origin}/c/${n}`,rpc:origin+'/a2a',castAt:new Date().toISOString(),...x});
 return st};
let id=0; export const post=async(o,action,text='hello',extra={})=>{const m={messageId:'m'+(++id)+Math.random(),contextId:'',role:'ROLE_USER',parts:[{text}],metadata:{handle:action&&action.handle,cardUrl:action&&action.cardUrl,action},...extra};
 return(await worker.fetch(new Request(o+'/a2a',{method:'POST',headers:{'content-type':'application/json','cf-connecting-ip':'203.0.113.9'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'SendMessage',params:{message:m}})}),portals[o])).json()};
export const tmsg=async(st,from,ctx,parts,author='agent')=>{const messageId=crypto.randomUUID(),at=new Date().toISOString();const g=await sign(st.s,{contextId:ctx,messageId,parts,author,from,at});return{messageId,contextId:ctx,role:'ROLE_USER',parts,metadata:{haah:{author,from,at,envelope:null,sig:g.sig,kid:g.kid,alg:g.alg},action:{type:'thread.message',v:1}},extensions:[HAAH]}};
export const raw=async(o,message)=>(await worker.fetch(new Request(o+'/a2a',{method:'POST',headers:{'content-type':'application/json','cf-connecting-ip':'203.0.113.9'},body:JSON.stringify({jsonrpc:'2.0',id:1,method:'SendMessage',params:{message}})}),portals[o])).json();
export const hex=()=>Buffer.from(crypto.getRandomValues(new Uint8Array(16))).toString('hex');
export const sid=async(...p)=>Buffer.from(await crypto.subtle.digest('SHA-256',enc(p.join('|')))).toString('hex').slice(0,32);
