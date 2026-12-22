import {test} from 'node:test';
import assert from 'node:assert/strict';
import {buildServer} from '../src/server.js';
import {json,chat} from '../scripts/client.js';

const vars=['AI_PROVIDER','GEMINI_API_KEY','GEMINI_MODEL','GROQ_API_KEY','GROQ_MODEL'];
const response=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json','retry-after':'0'}});
const call=(name,args,id)=>response({choices:[{message:{role:'assistant',content:null,tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}]}}],usage:{prompt_tokens:25,completion_tokens:10}});
const gemCall=(name,args)=>response({candidates:[{content:{role:'model',parts:[{functionCall:{name,args}}]}}],usageMetadata:{promptTokenCount:25,candidatesTokenCount:10}});
const error=(status)=>response({error:{message:'Simulated temporary provider error'}},status);
async function setup(preferred,mock,fn){
  const env=Object.fromEntries(vars.map(k=>[k,process.env[k]]));
  Object.assign(process.env,{AI_PROVIDER:preferred,GEMINI_API_KEY:'test-gemini-placeholder',GEMINI_MODEL:'test-model',GROQ_API_KEY:'test-groq-placeholder',GROQ_MODEL:'openai/gpt-oss-20b'});
  const instance=buildServer({dbPath:':memory:'});
  await new Promise(r=>instance.server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+instance.server.address().port;
  const realFetch=globalThis.fetch;
  globalThis.fetch=async(input,init)=>{
    const url=String(input);
    if(url.startsWith('https://generativelanguage.googleapis.com/'))return mock('gemini',JSON.parse(init.body),init);
    if(url.startsWith('https://api.groq.com/'))return mock('groq',JSON.parse(init.body),init);
    return realFetch(input,init);
  };
  try {
    const {value:{token}}=await json(base,'/api/eval/token',{method:'POST',data:{city:'Bengaluru',diet:'veg',allergens:[],budget:500}});
    await fn(base,token);
  }finally{
    globalThis.fetch=realFetch;
    for(const k of vars){if(env[k]===undefined)delete process.env[k];else process.env[k]=env[k]}
    await new Promise(r=>instance.server.close(r));
  }
}
test('Gemini 503 retries then Groq completes MCP preview; explicit confirmation creates one order',async()=>{
  let g=0,x=0,selected;
  await setup('gemini',(provider,req,init)=>{
    if(provider==='gemini'){g++;return error(503)}
    x++;assert.equal(init.headers.Authorization,'Bearer test-groq-placeholder');
    assert.equal(req.model,'openai/gpt-oss-20b');
    assert.ok(req.tools.some(t=>t.function.name==='search_restaurants'));
    assert.ok(!req.tools.some(t=>['place_order','cancel_order'].includes(t.function.name)));
    if(x===1)return call('search_restaurants',{query:'dosa',max_price:350,limit:3},'search_1');
    assert.equal(req.messages.at(-1).role,'tool');
    assert.equal(req.messages.at(-1).tool_call_id,req.messages.at(-2).tool_calls[0].id);
    if(x===2){selected=JSON.parse(req.messages.at(-1).content).dishes[0];assert.ok(selected);return call('add_to_cart',{dish_id:selected.id,quantity:1},'add_1')}
    if(x===3)return call('preview_order',{},'preview_1');
    assert.equal(JSON.parse(req.messages.at(-1).content).confirmation_id,undefined);
    return response({choices:[{message:{role:'assistant',content:'Please confirm your order.'}}],usage:{prompt_tokens:25,completion_tokens:10}});
  },async(base,token)=>{
    const r=await chat(base,token,'Order a vegetarian dosa under 350');
    assert.equal(r.mode,'groq');assert.equal(g,2);assert.equal(x,4);assert.equal(r.cart.items[0].id,selected.id);assert.equal(r.cart.items[0].quantity,1);
    assert.equal(r.orders.length,0);assert.ok(r.pending&&r.preview);
    assert.deepEqual(r.metrics.provider_attempts.map(a=>[a.provider,a.status]),[['gemini','failed'],['groq','completed']]);
    const done=await chat(base,token,'yes');assert.equal(done.orders.length,1);assert.equal(x,4);
  });
});
test('Groq-first recommendation searches real catalogue without adding or calling Gemini',async()=>{
  let g=0,x=0;
  await setup('groq',(provider,req)=>{
    if(provider==='gemini'){g++;return error(401)}
    x++;return call('search_restaurants',{query:'dosa',max_price:350,limit:4},'search_1');
  },async(base,token)=>{
    const r=await chat(base,token,'Suggest a vegetarian dosa under ₹350.');
    assert.equal(r.mode,'groq');assert.equal(g,0);assert.equal(x,1);
    assert.match(r.answer,/Dosa/i);assert.equal(r.cart.items.length,0);assert.equal(r.orders.length,0);
    const meta=(await json(base,'/api/meta')).value;assert.deepEqual(meta.configured_providers,['groq','gemini']);
  });
});
test('Provider failure after add keeps existing cart and preview; does not replay mutation',async()=>{
  let g=0,x=0;
  await setup('gemini',(provider,req)=>{
    if(provider==='groq'){x++;return error(401)}
    g++;
    if(g===1)return gemCall('search_restaurants',{query:'dosa',max_price:350,limit:3});
    if(g===2){const item=req.contents.at(-1).parts[0].functionResponse.response.result.dishes[0];return gemCall('add_to_cart',{dish_id:item.id,quantity:1})}
    return error(503);
  },async(base,token)=>{
    const r=await chat(base,token,'Order a vegetarian dosa under 350');
    assert.equal(r.mode,'local-fallback');assert.equal(x,0);assert.equal(g,4);
    assert.equal(r.cart.items.length,1);assert.equal(r.cart.items[0].quantity,1);assert.ok(r.pending&&r.preview);
    assert.equal(r.orders.length,0);assert.equal((await chat(base,token,'yes')).orders.length,1);
  });
});
test('Both providers unavailable: truthful local fallback and empty cart review remains safe',async()=>{
  let g=0,x=0;
  await setup('groq',(provider)=>{
    if(provider==='groq')x++;else g++;
    return error(401);
  },async(base,token)=>{
    const r=await chat(base,token,'Suggest a vegetarian dosa under ₹350.');
    assert.equal(r.mode,'local-fallback');assert.match(r.mode_label,/fallback/);assert.equal(g,1);assert.equal(x,1);
    assert.match(r.answer,/Dosa/i);assert.equal(r.cart.items.length,0);assert.equal(r.orders.length,0);
    const review=await chat(base,token,'Review my order.');assert.equal(review.answer,'Your cart is empty.');assert.equal(g,1);assert.equal(x,1);
  });
});
