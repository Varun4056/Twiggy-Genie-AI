import { AppError, assert, knownAllergens, diets } from './store.js';
const str={type:'string'}, num={type:'number'}, int={type:'integer'}, bool={type:'boolean'}, arr=items=>({type:'array',items});
const obj=(properties={},required=[])=>({type:'object',properties,required,additionalProperties:true});
const filter={query:str,city:str,restaurant_id:str,restaurant_name:str,cuisine:str,diet:{type:'string',enum:diets},veg_type:{type:'string',enum:['veg','egg','nonveg']},veg_only:bool,jain_friendly:bool,exclude_allergens:arr(str),min_price:num,max_price:num,max_total:num,quantity:int,min_rating:num,max_eta_minutes:num,min_spice_level:int,max_spice_level:int,sort_by:{type:'string',enum:['rating','price','eta']},limit:int};
const dish=obj({id:str,dish_id:str,restaurant_id:str,name:str,price:num,veg_type:str,jain_friendly:bool,allergens:arr(str),eta_minutes:int,spice_level:int,rating:num},['id','name','price','allergens']);
const restaurant=obj({id:str,name:str,city:str,cuisine:str,is_open:bool,rating:num,matching_dishes:arr(dish)},['id','name','city']);
const cart=obj({items:arr(dish),subtotal:num,delivery_fee:num,total:num,currency:str,revision:int,eta_minutes:int},['items','total']);
const order=obj({order_id:str,status:str,total:num,items:arr(dish),confirmation_id:str,requires_second_confirmation:bool,message:str},['status']);
function tool(name,description,inputSchema,outputSchema,readOnlyHint=false){return {name,description,inputSchema,outputSchema,annotations:{readOnlyHint,destructiveHint:!readOnlyHint,openWorldHint:false}}}
export const tools=[
  tool('search_restaurants','Find open restaurants and matching safe dishes in the authenticated user city. Supports dish/restaurant keyword, cuisine, diet, allergen, price, total, quantity, rating, spice and delivery ETA filters. Returns grounded dish IDs.',obj(filter),obj({restaurants:arr(restaurant),dishes:arr(dish),count:int},['restaurants','dishes','count']),true),
  tool('get_menu','Get a restaurant menu by ID. Items include eligibility and blocked reason; do not order blocked items.',obj({restaurant_id:str,...filter},['restaurant_id']),obj({restaurant,dishes:arr(dish),menu:arr(dish)},['restaurant','dishes']),true),
  tool('add_to_cart','Add a dish by dataset ID and quantity (default 1). mode=set changes quantity; remove deletes; replace swaps cart; clear empties it. Backend enforces user diet, allergens and closure.',obj({dish_id:str,quantity:{type:'integer',minimum:0,maximum:100},mode:{type:'string',enum:['add','set','remove','replace','clear']}}),cart),
  tool('view_cart','Get the authenticated user cart, item totals, delivery ETA and budget warning.',obj(),cart,true),
  tool('preview_order','Review current cart and obtain a short-lived single-use confirmation ID. Ask the user explicitly before placing. Above ₹2,000 a second confirmation is required.',obj(),obj({...cart.properties,confirmation_id:str,expires_at:str,requires_confirmation:bool,requires_second_confirmation:bool,delivery_address:str},['items','total','confirmation_id','expires_at'])),
  tool('place_order','Place only after explicit user approval of preview. Provide exact confirmation ID. If AWAITING_SECOND_CONFIRMATION, ask again and use the new ID only after approval.',obj({confirmation_id:str},['confirmation_id']),order),
  tool('track_order','Read an order status from the authenticated user only.',obj({order_id:str},['order_id']),order,true),
  tool('cancel_order','Cancel own order before it goes out for delivery, only on explicit user request.',obj({order_id:str},['order_id']),order)
];
export function validate(schema,v,path='arguments'){
  if(schema.type==='object'){
    assert(v&&typeof v==='object'&&!Array.isArray(v),'INVALID_ARGUMENT',path+' must be an object.');
    for(const key of schema.required||[])assert(Object.hasOwn(v,key),'INVALID_ARGUMENT',path+'.'+key+' is required.');
    for(const [key,value] of Object.entries(v))if(schema.properties?.[key])validate(schema.properties[key],value,path+'.'+key);
  }else if(schema.type==='array'){assert(Array.isArray(v)&&v.length<=100,'INVALID_ARGUMENT',path+' must be an array.');v.forEach((x,i)=>validate(schema.items,x,path+'['+i+']'))}
  else if(schema.type==='integer')assert(Number.isInteger(v),'INVALID_ARGUMENT',path+' must be an integer.');
  else if(schema.type==='number')assert(typeof v==='number'&&Number.isFinite(v),'INVALID_ARGUMENT',path+' must be a number.');
  else assert(typeof v===schema.type,'INVALID_ARGUMENT',path+' must be '+schema.type+'.');
  if(schema.enum)assert(schema.enum.includes(v),'INVALID_ARGUMENT',path+' is not supported.');
  if(schema.minimum!==undefined)assert(v>=schema.minimum,'INVALID_ARGUMENT',path+' below minimum.');
  if(schema.maximum!==undefined)assert(v<=schema.maximum,'INVALID_ARGUMENT',path+' above maximum.');
}
export function dispatch(commerce,user,name,args={},constraints={}){
  const t=tools.find(t=>t.name===name);assert(t,'UNKNOWN_TOOL','Unknown MCP tool.');
  validate(t.inputSchema,args);
  // Constraints from the web agent only tighten the user's profile.
  const merged={...args,...constraints};
  for(const k of ['max_price','max_total','max_eta_minutes','max_spice_level'])if(args[k]!=null&&constraints[k]!=null)merged[k]=Math.min(args[k],constraints[k]);
  merged.exclude_allergens=[...new Set([...(args.exclude_allergens||[]),...(constraints.exclude_allergens||[])])];
  const f={search_restaurants:()=>commerce.search(user,merged),get_menu:()=>commerce.menu(user,merged),add_to_cart:()=>commerce.add(user,args,constraints),view_cart:()=>commerce.cart(user),preview_order:()=>commerce.preview(user,constraints),place_order:()=>commerce.place(user,args,constraints),track_order:()=>commerce.track(user,args),cancel_order:()=>commerce.cancel(user,args)}[name];
  return f();
}
export function rpc(commerce,user,body,constraints={}){
  const id=body?.id??null;
  const ok=result=>({jsonrpc:'2.0',id,result});
  const error=(code,message)=>({jsonrpc:'2.0',id,error:{code,message}});
  if(!body||body.jsonrpc!=='2.0'||typeof body.method!=='string')return error(-32600,'Invalid Request');
  if(body.method.startsWith('notifications/')&&!Object.hasOwn(body,'id'))return null;
  switch(body.method){
    case 'initialize':return ok({protocolVersion:['2025-03-26','2025-06-18','2025-11-25','2026-07-28','2024-11-05'].includes(body.params?.protocolVersion)?body.params.protocolVersion:'2025-11-25',capabilities:{tools:{listChanged:false}},serverInfo:{name:'twiggy-genie',version:'1.0.0'},instructions:'Authenticate per user. Ask before place_order and follow second-confirmation flow. Never override diet or allergens.'});
    case 'ping':return ok({});
    case 'tools/list':return ok({tools});
    case 'resources/list':return ok({resources:[]});
    case 'prompts/list':return ok({prompts:[]});
    case 'tools/call':{
      if(!tools.some(t=>t.name===body.params?.name))return error(-32602,'Unknown tool');
      try{const data=dispatch(commerce,user,body.params.name,body.params.arguments||{},constraints);return ok({content:[{type:'text',text:JSON.stringify(data)}],structuredContent:data,isError:false})}
      catch(e){const data={error:e instanceof AppError?e.code:'INTERNAL_ERROR',message:e instanceof AppError?e.message:'Tool failed.',...(e.details||{})};return ok({content:[{type:'text',text:JSON.stringify(data)}],isError:true});}
    }
    default:return error(-32601,'Method not found');
  }
}
export class McpClient{
  constructor(url,token,internalSecret){this.url=url;this.token=token;this.internalSecret=internalSecret;this.id=0}
  async rpc(method,params={}){
    const r=await fetch(this.url,{method:'POST',headers:{'Content-Type':'application/json','Accept':'application/json, text/event-stream','Authorization':'Bearer '+this.token,'MCP-Protocol-Version':'2025-11-25',...(this.internalSecret?{'X-Genie-Internal':this.internalSecret}:{})},body:JSON.stringify({jsonrpc:'2.0',id:++this.id,method,params}),signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw new Error('MCP HTTP '+r.status);
    const out=await r.json();if(out.error)throw new Error(out.error.message);return out.result;
  }
  async call(name,args){const r=await this.rpc('tools/call',{name,arguments:args});return r.structuredContent||JSON.parse(r.content[0].text)}
}
