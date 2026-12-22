import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { makeStore,AppError,assert,cities,knownAllergens,diets,restaurants,dishes } from './store.js';
import { createCommerce } from './commerce.js';
import { rpc,dispatch } from './mcp.js';
import { createAgent,providerMetadata } from './agent.js';

const files={'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8']};
const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body))};
async function body(req){let data='';for await(const c of req){data+=c;assert(Buffer.byteLength(data)<=65536,'PAYLOAD_TOO_LARGE','Payload exceeds 64KB.',413)}try{return data?JSON.parse(data):{}}catch{throw new AppError('INVALID_JSON','Invalid JSON.')}}
const events=(res)=>{res.writeHead(200,{'Content-Type':'text/event-stream; charset=utf-8','Cache-Control':'no-cache, no-transform','Connection':'keep-alive','X-Accel-Buffering':'no'});res.flushHeaders();return value=>{if(!res.destroyed)res.write('data: '+JSON.stringify(value)+'\n\n')}};
export function buildServer({dbPath=process.env.DB_PATH||'./storage/twiggy.sqlite'}={}){
  const store=makeStore(dbPath),commerce=createCommerce(store),internalSecret=randomBytes(32).toString('hex');
  const rate=new Map(),server=createServer(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'");
    let url;
    try{
      url=new URL(req.url,'http://localhost');const path=url.pathname,method=req.method;
      const json=async()=>{const v=await body(req);assert(v&&typeof v==='object'&&!Array.isArray(v),'INVALID_JSON','Expected a JSON object.');return v};
      if(method==='GET'&&files[path]){const [f,mime]=files[path];res.writeHead(200,{'Content-Type':mime,'Cache-Control':'no-cache'});return res.end(readFileSync(new URL('../public/'+f,import.meta.url)))}
      if(path==='/health'||path==='/api/health')return send(res,200,{status:'ok',restaurants:restaurants.length,dishes:dishes.length,...providerMetadata()});
      if(method==='GET'&&path==='/api/meta')return send(res,200,{cities:Object.keys(cities),allergens:knownAllergens,diets,...providerMetadata()});
      const art=method==='GET'&&/^\/art\/([a-z0-9-]+)\.svg$/.exec(path);
      if(art){try{const svg=readFileSync(new URL('../public/art/'+art[1]+'.svg',import.meta.url));res.writeHead(200,{'Content-Type':'image/svg+xml; charset=utf-8','Cache-Control':'public, max-age=86400'});return res.end(svg)}catch{throw new AppError('NOT_FOUND','Image not found.',404)}}
      // Same-origin browser; external MCP clients normally have no Origin.
      if(req.headers.origin){const origin=new URL(req.headers.origin);assert(origin.host===req.headers.host||process.env.ALLOWED_ORIGIN===req.headers.origin,'ORIGIN_FORBIDDEN','Origin is not permitted.',403)}
      if(method==='POST'&&['/api/auth/signup','/api/auth/login','/api/eval/token'].includes(path)){
        const key=req.socket.remoteAddress||'unknown',now=Date.now();const bucket=rate.get(key)||{start:now,count:0};if(now-bucket.start>60000){bucket.start=now;bucket.count=0}bucket.count++;rate.set(key,bucket);
        assert(bucket.count<=180,'RATE_LIMIT','Too many requests. Try again shortly.',429);
        const v=await json();return send(res,path==='/api/auth/login'?200:201,path==='/api/auth/login'?store.login(v):store.create(v,path==='/api/eval/token'));
      }
      const user=store.authenticate(req.headers.authorization);
      if(path==='/mcp'){
        if(method==='GET'||method==='DELETE'){res.writeHead(405,{'Allow':'POST'});return res.end();}
        assert(method==='POST','METHOD_NOT_ALLOWED','MCP requires POST.',405);
        const v=await body(req),scope=req.headers['x-genie-internal']===internalSecret?store.state(user.id).constraints:{};
        const result=rpc(commerce,user,v,scope);
        if(result===null){res.writeHead(202);return res.end()}
        return send(res,200,result);
      }
      if(method==='GET'&&path==='/api/profile')return send(res,200,user);
      if(method==='PATCH'&&path==='/api/profile')return send(res,200,store.setProfile(user.id,await json()));
      if(method==='POST'&&path==='/api/auth/logout'){store.logout(req.headers.authorization);return send(res,200,{ok:true})}
      if(path==='/api/chat/reset'&&method==='POST'){store.saveState(user.id,{history:[],constraints:{},pending:null});return send(res,200,{ok:true})}
      if(path==='/api/chat'&&method==='POST'){
        const v=await json();assert(typeof v.message==='string'&&v.message.trim()&&v.message.length<=2000,'INVALID_MESSAGE','Enter a message of 1–2,000 characters.');
        const token=req.headers.authorization.split(/\s+/)[1];
        const emit=events(res);emit({type:'start'});
        const result=await agent.chat(user,token,v.message,emit);
        // Tool trace arrives at execution time; stream the grounded final text in chunks.
        for(const part of result.answer.match(/.{1,80}(?:\s|$)|.{1,80}/gs)||[])emit({type:'delta',text:part});
        emit({type:'done',...result,cart:commerce.cart(user),orders:commerce.orders(user)});return res.end();
      }
      if(path==='/api/orders/events'&&method==='GET'){
        const emit=events(res);let previous='';const tick=()=>{const value=commerce.orders(user),key=JSON.stringify(value);if(key!==previous){previous=key;emit({type:'orders',orders:value})}else if(!res.destroyed)res.write(': heartbeat\n\n')};tick();const timer=setInterval(tick,3000);res.on('close',()=>clearInterval(timer));return;
      }
      if(method==='GET'&&path==='/api/orders')return send(res,200,{orders:commerce.orders(user)});
      if(method==='GET'&&path==='/api/cart')return send(res,200,commerce.cart(user));
      if(method==='GET'&&path==='/api/restaurants'){
        let filters=Object.fromEntries(url.searchParams);for(const k of ['max_total','max_price','max_eta_minutes','min_rating','limit','min_spice_level','max_spice_level','quantity'])if(filters[k]!=null)filters[k]=Number(filters[k]);
        return send(res,200,commerce.search(user,filters))
      }
      if(method==='GET'&&path.startsWith('/api/restaurants/'))return send(res,200,commerce.menu(user,{restaurant_id:path.split('/')[3]}));
      if(method==='POST'&&path.startsWith('/api/tools/')){
        const name=path.split('/')[3];return send(res,200,dispatch(commerce,user,name,await json()));
      }
      throw new AppError('NOT_FOUND','Route not found.',404);
    }catch(e){
      if(res.headersSent){res.end();return}
      if(!(e instanceof AppError))console.error('Request error:',e.message);
      send(res,e instanceof AppError?e.status:500,{error:e instanceof AppError?e.code:'INTERNAL_ERROR',message:e instanceof AppError?e.message:'Internal server error.',...(e.details||{})});
    }
  });
  const agent=createAgent(store,{internalSecret,mcpUrl:()=> 'http://127.0.0.1:'+server.address().port+'/mcp'});
  server.requestTimeout=180000;
  server.on('close',()=>store.db.close());
  return {server,store,commerce};
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  const {server}=buildServer();const port=Number(process.env.PORT)||8080;server.listen(port,'0.0.0.0',()=>console.log('Twiggy Genie running at http://localhost:'+port));
}
