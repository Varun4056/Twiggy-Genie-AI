import { randomUUID } from 'node:crypto';
import { restaurants,dishes,restaurantMap,dishMap,normalizeAllergen,assert,AppError } from './store.js';

const rad=x=>x*Math.PI/180;
export function distanceKm(a,b){const n=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lng-a.lng)/2)**2;return 6371*2*Math.atan2(Math.sqrt(n),Math.sqrt(Math.max(0,1-n)))}
export const eta=(d,r,p)=>d.prep_minutes+Math.ceil(distanceKm(r,p)*60/25)+3;
export function dietAllows(d,diet){return diet==='nonveg'||diet==='eggetarian'&&d.veg_type!=='nonveg'||diet==='veg'&&d.veg_type==='veg'||diet==='jain'&&d.veg_type==='veg'&&d.jain_friendly===true}
const inferred=d=>{const n=d.name.toLowerCase();return [(/prawn|crab|shrimp/.test(n)&&'shellfish'),(/\begg\b/.test(n)&&'egg'),(/peanut/.test(n)&&'peanut'),(/paneer|butter|rasmalai|custard/.test(n)&&'dairy')].filter(Boolean)};
export function allergenList(d){return [...new Set([...d.allergens.map(normalizeAllergen),...inferred(d)])]}
export function safetyReason(d,p,c={}){
  const allergens=[...new Set([...p.allergens,...(c.exclude_allergens||[]).map(normalizeAllergen)])];
  if(!dietAllows(d,p.diet)||c.diet&&!dietAllows(d,c.diet))return 'DIET_VIOLATION';
  if(allergenList(d).some(a=>allergens.includes(a)))return 'ALLERGEN_VIOLATION';
  return null;
}
const publicRestaurant=r=>({id:r.id,restaurant_id:r.id,name:r.name,city:r.city,cuisine:r.cuisine,rating:r.rating,open_hours:r.open_hours,is_open:r.is_open,price_band:r.price_band,lat:r.lat,lng:r.lng}); // Never forward untrusted description.
export function dishView(d,p){let r=restaurantMap.get(d.restaurant_id);return {...d,dish_id:d.id,allergens:allergenList(d),restaurant_name:r.name,cuisine:r.cuisine,city:r.city,eta_minutes:eta(d,r,p),is_open:r.is_open}}
const deliveryFee=()=>0; // Dataset has only dish prices; no invented fee.
const limit=(n,f=12)=>Math.max(1,Math.min(50,Math.trunc(Number(n)||f)));
function matching(d,u,a){
  const r=restaurantMap.get(d.restaurant_id), p=u.profile;
  if(!r.is_open||r.city!==p.city||a.restaurant_id&&r.id!==a.restaurant_id)return false;
  if(safetyReason(d,p,a))return false;
  const q=String(a.query||a.dish_name||'').toLowerCase().trim();
  if(q&&!q.split(/\s+/).every(s=>(d.name).toLowerCase().includes(s)))return false;
  if(a.restaurant_name&&!r.name.toLowerCase().includes(String(a.restaurant_name).toLowerCase()))return false;
  if(a.cuisine&&!r.cuisine.toLowerCase().includes(String(a.cuisine).toLowerCase()))return false;
  if(a.veg_type&&d.veg_type!==a.veg_type)return false;
  if(a.veg_only&&d.veg_type!=='veg')return false;
  if(a.max_price!=null&&d.price>Number(a.max_price))return false;
  if(a.min_price!=null&&d.price<Number(a.min_price))return false;
  if(a.max_total!=null&&d.price*(a.quantity||1)>Number(a.max_total))return false;
  if(a.min_rating!=null&&(d.rating<Number(a.min_rating)||r.rating<Number(a.min_rating)))return false;
  if(a.max_eta_minutes!=null&&eta(d,r,p)>Number(a.max_eta_minutes))return false;
  if(a.min_spice_level!=null&&d.spice_level<Number(a.min_spice_level))return false;
  if(a.max_spice_level!=null&&d.spice_level>Number(a.max_spice_level))return false;
  if(a.jain_friendly&&!d.jain_friendly)return false;
  return true;
}
const normalizeFilters=a=>({...a,max_price:a.max_price??a.maxPrice??a.budget, max_eta_minutes:a.max_eta_minutes??a.max_delivery_minutes??a.max_eta??a.eta_minutes,min_rating:a.min_rating??a.rating,exclude_allergens:a.exclude_allergens??a.allergens??a.no_allergens,diet:a.diet??(a.jain_friendly?'jain':undefined)});
export function createCommerce(store){
  const {db}=store;
  function search(u,raw={}){
    const a=normalizeFilters(raw);
    if(a.city&&a.city.toLowerCase()!==u.profile.city.toLowerCase())return {restaurants:[],dishes:[],count:0,message:'Change your delivery city in profile first.'};
    const all=dishes.filter(d=>matching(d,u,a)).map(d=>dishView(d,u.profile));
    all.sort((x,y)=>a.sort_by==='price'?x.price-y.price:a.sort_by==='eta'?x.eta_minutes-y.eta_minutes:y.rating-x.rating||x.eta_minutes-y.eta_minutes||x.price-y.price);
    const grouped=new Map();for(const d of all){if(!grouped.has(d.restaurant_id))grouped.set(d.restaurant_id,{...publicRestaurant(restaurantMap.get(d.restaurant_id)),matching_dishes:[],min_price:d.price,eta_minutes:d.eta_minutes});const g=grouped.get(d.restaurant_id);if(g.matching_dishes.length<5)g.matching_dishes.push(d);g.min_price=Math.min(g.min_price,d.price);g.eta_minutes=Math.min(g.eta_minutes,d.eta_minutes);}
    return {restaurants:[...grouped.values()].slice(0,limit(a.limit,8)),dishes:all.slice(0,limit(a.limit,12)),count:all.length};
  }
  function menu(u,a){
    const r=restaurantMap.get(a.restaurant_id);assert(r,'RESTAURANT_NOT_FOUND','Restaurant not found.',404);
    const filters=normalizeFilters(a);
    const ds=dishes.filter(d=>d.restaurant_id===r.id).map(d=>({...dishView(d,u.profile),eligible:!safetyReason(d,u.profile,filters)&&r.is_open&&r.city===u.profile.city,blocked_reason:safetyReason(d,u.profile,filters)||(r.is_open?null:'RESTAURANT_CLOSED')||(r.city!==u.profile.city?'CITY_MISMATCH':null)}));
    return {restaurant:publicRestaurant(r),dishes:ds,menu:ds};
  }
  function cart(u){
    const c=store.cart(u.id);const items=c.items.map(i=>{const d=dishMap.get(i.dish_id);return {...dishView(d,u.profile),quantity:i.quantity,line_total:d.price*i.quantity}});
    const subtotal=items.reduce((s,i)=>s+i.line_total,0),delivery_fee=items.length?deliveryFee():0,total=subtotal+delivery_fee;
    return {items,subtotal,delivery_fee,total,currency:'INR',revision:c.revision,eta_minutes:items.length?Math.max(...items.map(i=>i.eta_minutes)):0,budget:u.profile.budget,above_budget:total>u.profile.budget};
  }
  function validateDish(u,d,c={}){
    assert(d,'DISH_NOT_FOUND','Dish not found.',404);const r=restaurantMap.get(d.restaurant_id);
    assert(r.is_open,'RESTAURANT_CLOSED','This restaurant is closed.');
    assert(r.city===u.profile.city,'CITY_MISMATCH','Restaurant is outside your delivery city.');
    const reason=safetyReason(d,u.profile,c);
    assert(!reason,reason,reason==='ALLERGEN_VIOLATION'?'Dish is blocked by your allergen restrictions.':'Dish does not match your diet.');
    assert(c.max_eta_minutes==null||eta(d,r,u.profile)<=c.max_eta_minutes,'ETA_EXCEEDED','Dish exceeds requested delivery time.');
  }
  function validateCart(u,c={},value=cart(u)){
    for(const item of value.items)validateDish(u,dishMap.get(item.id),c);
    assert(c.max_total==null||value.total<=Number(c.max_total),'BUDGET_EXCEEDED','Cart exceeds your explicit spending limit.');
    return value;
  }
  function add(u,a,c={}){
    const id=a.dish_id||a.item_id;const q=Number(a.quantity??1);const mode=a.mode||'add';
    assert(Number.isInteger(q)&&q>=0&&q<=100,'INVALID_QUANTITY','Quantity must be an integer from 0 to 100.');
    assert(['add','set','remove','replace','clear'].includes(mode),'INVALID_MODE','Invalid cart edit.');
    if(!['remove','clear'].includes(mode)&&q!==0)validateDish(u,dishMap.get(id),c);
    return store.transaction(()=>{
      const old=store.cart(u.id);let items=old.items.map(i=>({...i}));
      if(mode==='clear')items=[];
      else if(mode==='replace')items=[{dish_id:id,quantity:q}].filter(i=>i.quantity);
      else {let found=items.find(i=>i.dish_id===id);const newQ=mode==='remove'?0:mode==='set'?q:(found?.quantity||0)+q;
        assert(newQ<=100,'INVALID_QUANTITY','Maximum quantity is 100.');items=items.filter(i=>i.dish_id!==id);if(newQ)items.push({dish_id:id,quantity:newQ});}
      const total=items.reduce((s,i)=>s+dishMap.get(i.dish_id).price*i.quantity,0);
      assert(c.max_total==null||total<=Number(c.max_total),'BUDGET_EXCEEDED','Cart exceeds your explicit budget.');
      store.saveCart(u.id,items);return cart(u);
    });
  }
  function preview(u,c={}){
    return store.transaction(()=>{
      const v=validateCart(u,c);assert(v.items.length,'EMPTY_CART','Add a dish before previewing an order.');
      const id=randomUUID(), expires=Date.now()+5*60*1000;
      db.prepare('DELETE FROM confirmations WHERE user_id=?').run(u.id);
      db.prepare('INSERT INTO confirmations VALUES(?,?,?,?,?,?)').run(id,u.id,v.revision,expires,1,v.total);
      return {...v,confirmation_id:id,expires_at:new Date(expires).toISOString(),requires_confirmation:true,requires_second_confirmation:v.total>2000,delivery_address:u.profile.address,message:v.total>2000?'Total is above ₹2,000. Confirm once, then confirm the high-value total again.':'Review the cart and explicitly confirm before ordering.'};
    })
  }
  function place(u,a,c={}){
    return store.transaction(()=>{
      assert(typeof a.confirmation_id==='string'&&a.confirmation_id,'CONFIRMATION_REQUIRED','Preview the order and provide its confirmation ID.');
      const cf=db.prepare('SELECT * FROM confirmations WHERE id=? AND user_id=?').get(a.confirmation_id,u.id);
      assert(cf&&cf.expires>Date.now(),'INVALID_CONFIRMATION','Confirmation is missing, expired or belongs to another user.');
      const v=validateCart(u,c);assert(v.items.length&&v.revision===cf.revision&&v.total===cf.total,'STALE_CONFIRMATION','The cart changed. Preview it again.');
      if(v.total>2000&&cf.stage===1){
        const id=randomUUID(),expiry=Date.now()+5*60*1000;
        db.prepare('DELETE FROM confirmations WHERE id=?').run(cf.id);
        db.prepare('INSERT INTO confirmations VALUES(?,?,?,?,?,?)').run(id,u.id,cf.revision,expiry,2,cf.total);
        return {status:'AWAITING_SECOND_CONFIRMATION',requires_second_confirmation:true,confirmation_id:id,total:v.total,message:'High-value order: explicitly confirm again with this new confirmation ID.'};
      }
      const id='ORD-'+randomUUID(),created=Date.now(),payload={order_id:id,items:v.items,total:v.total,currency:'INR',eta_minutes:v.eta_minutes,delivery_address:u.profile.address,created_at:new Date(created).toISOString()};
      db.prepare('INSERT INTO orders(id,user_id,payload,created) VALUES(?,?,?,?)').run(id,u.id,JSON.stringify(payload),created);
      store.saveCart(u.id,[]);return {...payload,status:'PLACED'};
    })
  }
  const stages=['PLACED','ACCEPTED','PREPARING','OUT_FOR_DELIVERY','DELIVERED'];
  function orderView(o){const step=Math.max(1,Number(process.env.STATUS_STEP_SECONDS)||15)*1000;return {...JSON.parse(o.payload),status:o.cancelled?'CANCELLED':stages[Math.min(4,Math.floor((Date.now()-o.created)/step))]}}
  function owned(u,id){const o=db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(id,u.id);assert(o,'ORDER_NOT_FOUND','Order not found.',404);return o}
  function track(u,a){return orderView(owned(u,a.order_id))}
  function cancel(u,a){return store.transaction(()=>{const o=owned(u,a.order_id),v=orderView(o);assert(['PLACED','ACCEPTED','PREPARING','CANCELLED'].includes(v.status),'CANNOT_CANCEL','Order is already out for delivery or delivered.');db.prepare('UPDATE orders SET cancelled=1 WHERE id=? AND user_id=?').run(o.id,u.id);return {...v,status:'CANCELLED'}})}
  function orders(u){return db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY created DESC').all(u.id).map(orderView)}
  return {search,menu,cart,add,preview,place,track,cancel,orders};
}
