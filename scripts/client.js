export async function json(base,path,{token,method='GET',data}={}){
  const r=await fetch(base+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{body:JSON.stringify(data)}:{})});
  const value=await r.json();return {status:r.status,value};
}
export async function chat(base,token,message){
  const r=await fetch(base+'/api/chat',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify({message})});
  if(!r.ok)throw new Error('HTTP '+r.status);
  const events=(await r.text()).split('\n').filter(x=>x.startsWith('data: ')).map(x=>JSON.parse(x.slice(6)));
  const done=events.find(x=>x.type==='done');if(!done)throw new Error('Stream ended without result');return {...done,events};
}
