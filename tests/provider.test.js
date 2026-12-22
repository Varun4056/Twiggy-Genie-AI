import {describe,test} from 'node:test';
import assert from 'node:assert/strict';
import {buildServer} from '../src/server.js';
import {json,chat} from '../scripts/client.js';

async function withGemini(run){
  process.env.GEMINI_API_KEY='test-placeholder-not-a-real-key';
  process.env.GEMINI_MODEL='test-model';
  const instance=buildServer({dbPath:':memory:'});
  await new Promise(r=>instance.server.listen(0,'127.0.0.1',r));
  const base='http://127.0.0.1:'+instance.server.address().port;
  const realFetch=globalThis.fetch;
  try{await run({base,realFetch})}
  finally{globalThis.fetch=realFetch;delete process.env.GEMINI_API_KEY;delete process.env.GEMINI_MODEL;await new Promise(r=>instance.server.close(r))}
}
const tokenFor=async base=> (await json(base,'/api/eval/token',{method:'POST',data:{city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:500}})).value.token;
const modelReply=part=>({candidates:[{content:{role:'model',parts:[part]}}],usageMetadata:{promptTokenCount:100,candidatesTokenCount:20}});

describe('gemini provider',{concurrency:false},()=>{
  test('Gemini function loop preserves model parts and executes only real MCP tools',async()=>{
    await withGemini(async({base,realFetch})=>{
      let count=0,selected;
      globalThis.fetch=async(input,init)=>{
        if(!String(input).startsWith('https://generativelanguage.googleapis.com/'))return realFetch(input,init);
        const req=JSON.parse(init.body);
        assert.ok(req.tools[0].functionDeclarations.some(f=>f.name==='search_restaurants'));
        assert.ok(!req.tools[0].functionDeclarations.some(f=>f.name==='place_order'));
        let part;
        if(count===0)part={functionCall:{name:'search_restaurants',args:{query:'dosa',max_price:300,limit:2}},thoughtSignature:'opaque-test-signature'};
        else if(count===1){const result=req.contents.at(-1).parts[0].functionResponse.response.result;selected=result.dishes[0];assert.ok(selected);assert.equal(req.contents.at(-2).parts[0].thoughtSignature,'opaque-test-signature');part={functionCall:{name:'add_to_cart',args:{dish_id:selected.id,quantity:1}}}}
        else if(count===2)part={functionCall:{name:'preview_order',args:{}}};
        else part={text:'Please confirm your order.'};
        count++;
        return new Response(JSON.stringify(modelReply(part)),{status:200,headers:{'Content-Type':'application/json'}});
      };
      const token=await tokenFor(base);
      const result=await chat(base,token,'Order a dosa under 300');
      assert.equal(result.mode,'gemini');
      assert.equal(result.mode_label,'Live Gemini');
      assert.ok(result.pending&&result.preview);
      assert.equal(result.cart.items[0].id,selected.id);
      assert.equal(result.orders.length,0);
      assert.equal(result.metrics.input_tokens,400);
      const ok=await chat(base,token,'yes');
      assert.equal(ok.orders.length,1);
      assert.equal(count,4);
    });
  });

  test('retries HTTP 503 and 429, then accepts the grounded model reply',async()=>{
    await withGemini(async({base,realFetch})=>{
      const statuses=[503,429];
      globalThis.fetch=async(input,init)=>{
        if(!String(input).startsWith('https://generativelanguage.googleapis.com/'))return realFetch(input,init);
        const status=statuses.shift();
        if(status)return new Response(JSON.stringify({error:{message:'busy'}}),{status,headers:{'Content-Type':'application/json','retry-after':'0'}});
        return new Response(JSON.stringify(modelReply({text:'What kind of dosa would you like?'})),{status:200,headers:{'Content-Type':'application/json'}});
      };
      const result=await chat(base,await tokenFor(base),'Order a dosa under 300');
      assert.equal(statuses.length,0);
      assert.equal(result.mode,'gemini');
      assert.match(result.answer,/dosa/i);
      assert.equal(result.cart.items.length,0);
    });
  });

  test('retries a timeout, and a non-retryable 400 falls back without extra attempts',async()=>{
    await withGemini(async({base,realFetch})=>{
      let attempts=0;
      globalThis.fetch=async(input,init)=>{
        if(!String(input).startsWith('https://generativelanguage.googleapis.com/'))return realFetch(input,init);
        attempts++;
        if(attempts===1){const error=new Error('timed out');error.name='TimeoutError';throw error}
        return new Response(JSON.stringify(modelReply({text:'Tell me the cuisine you want.'})),{status:200,headers:{'Content-Type':'application/json'}});
      };
      const first=await chat(base,await tokenFor(base),'Order a dosa under 300');
      assert.equal(first.mode,'gemini');
      assert.equal(attempts,2);
      attempts=0;
      globalThis.fetch=async(input,init)=>{
        if(!String(input).startsWith('https://generativelanguage.googleapis.com/'))return realFetch(input,init);
        attempts++;
        return new Response(JSON.stringify({error:{message:'bad request'}}),{status:400,headers:{'Content-Type':'application/json'}});
      };
      const second=await chat(base,await tokenFor(base),'Order a dosa under 300');
      assert.equal(attempts,1);
      assert.equal(second.mode,'local-fallback');
      assert.match(second.mode_label,/Local planner fallback/);
    });
  });

  test('does not repeat an identical search against MCP',async()=>{
    await withGemini(async({base,realFetch})=>{
      let modelCalls=0,searches=0;
      globalThis.fetch=async(input,init)=>{
        const url=String(input);
        if(url.includes('/mcp')){const body=JSON.parse(init.body);if(body.params?.name==='search_restaurants')searches++;return realFetch(input,init)}
        if(!url.startsWith('https://generativelanguage.googleapis.com/'))return realFetch(input,init);
        modelCalls++;
        const part=modelCalls<3?{functionCall:{name:'search_restaurants',args:{query:'dosa',limit:1}}}:{text:'I found dosa options in the catalogue.'};
        return new Response(JSON.stringify(modelReply(part)),{status:200,headers:{'Content-Type':'application/json'}});
      };
      const result=await chat(base,await tokenFor(base),'Order a dosa under 300');
      assert.equal(searches,1);
      assert.equal(result.metrics.tool_calls,1);
      assert.equal(result.cart.items.length,0);
      assert.match(result.answer,/catalogue|dosa/i);
    });
  });
});
