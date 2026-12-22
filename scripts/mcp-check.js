import { McpClient } from '../src/mcp.js';
const base=process.env.BASE_URL||'http://localhost:8080',r=await fetch(base+'/api/eval/token',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({city:'Bengaluru',diet:'veg',allergens:['peanut'],budget:500})});if(!r.ok)throw Error('token request failed');
const {token}=await r.json(),client=new McpClient(base+'/mcp',token);
console.log(await client.rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'twiggy-check',version:'1.0'}}));
const list=await client.rpc('tools/list');console.log(list.tools.map(t=>t.name));
console.log('Menu R001:',(await client.call('get_menu',{restaurant_id:'R001'})).dishes.length,'items');
console.log('Filtered search:',(await client.call('search_restaurants',{max_price:300,max_eta_minutes:30})).dishes.length,'items');
