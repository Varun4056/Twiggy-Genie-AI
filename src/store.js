import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';

export const cities = {
  Bengaluru:[12.9716,77.5946], Mumbai:[19.076,72.8777], Delhi:[28.6139,77.209],
  Hyderabad:[17.385,78.4867], Chennai:[13.0827,80.2707], Pune:[18.5204,73.8567]
};
export const diets = ['veg','jain','eggetarian','nonveg'];
export const knownAllergens = ['peanut','egg','shellfish','soy','dairy','tree_nut','gluten'];
export const readData = name => JSON.parse(readFileSync(new URL('../data/'+name+'.json',import.meta.url),'utf8'));
export const restaurants = readData('restaurants');
export const dishes = readData('dishes');
export const restaurantMap = new Map(restaurants.map(r=>[r.id,r]));
export const dishMap = new Map(dishes.map(d=>[d.id,d]));
export class AppError extends Error { constructor(code,message,status=400,details={}){super(message);this.code=code;this.status=status;this.details=details;} }
export const assert = (condition,code,message,status=400,details={}) => {if(!condition)throw new AppError(code,message,status,details)};
const digest = value=>createHash('sha256').update(value).digest('hex');
export function normalizeAllergen(a){
  const x=String(a).toLowerCase().trim().replace(/[ -]/g,'_');
  return ({peanuts:'peanut',nuts:'tree_nut',tree_nuts:'tree_nut',milk:'dairy',eggs:'egg',wheat:'gluten',prawns:'shellfish',shrimp:'shellfish',soya:'soy'})[x]||x;
}
export function profile(raw={}, previous={}){
  const p={...previous,...raw};
  const city=Object.keys(cities).find(c=>c.toLowerCase()===String(p.city||'Bengaluru').toLowerCase());
  assert(city,'INVALID_CITY','Choose one of the six supported cities.');
  const diet=({vegetarian:'veg','non-veg':'nonveg',egg:'eggetarian'})[p.diet]||p.diet||'nonveg';
  assert(diets.includes(diet),'INVALID_DIET','Choose veg, jain, eggetarian or nonveg.');
  assert(p.allergens===undefined||Array.isArray(p.allergens),'INVALID_ALLERGENS','Allergens must be a list.');
  const allergens=[...new Set((p.allergens||[]).map(normalizeAllergen))];
  assert(allergens.every(a=>knownAllergens.includes(a)),'INVALID_ALLERGENS','Use supported allergen labels.');
  const budget=Number(p.budget??500);
  assert(Number.isFinite(budget)&&budget>=1&&budget<=100000,'INVALID_BUDGET','Budget must be between ₹1 and ₹100,000.');
  const addr=typeof p.address==='object'&&p.address?p.address:{};
  const sameCity=previous.city===city;
  const lat=Number(raw.lat??addr.lat??(sameCity?p.lat:undefined)??cities[city][0]);
  const lng=Number(raw.lng??addr.lng??(sameCity?p.lng:undefined)??cities[city][1]);
  assert(Number.isFinite(lat)&&Math.abs(lat)<=90&&Number.isFinite(lng)&&Math.abs(lng)<=180,'INVALID_ADDRESS','Invalid address coordinates.');
  const address=String((typeof p.address==='string'?p.address:addr.label||addr.line)||city+' city centre').trim().slice(0,250);
  return {city,diet,allergens,budget,lat,lng,address};
}
export function makeStore(path=process.env.DB_PATH||'./storage/twiggy.sqlite'){
  if(path!==':memory:') mkdirSync(dirname(resolve(path)),{recursive:true});
  const db=new DatabaseSync(path);
  db.exec(`
  PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY, email TEXT UNIQUE, name TEXT NOT NULL, password TEXT, profile TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS tokens(hash TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS carts(user_id TEXT PRIMARY KEY REFERENCES users(id),items TEXT NOT NULL, revision INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS confirmations(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),revision INTEGER NOT NULL,expires INTEGER NOT NULL,stage INTEGER NOT NULL,total INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY,user_id TEXT NOT NULL REFERENCES users(id),payload TEXT NOT NULL,created INTEGER NOT NULL,cancelled INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS sessions(user_id TEXT PRIMARY KEY REFERENCES users(id),state TEXT NOT NULL);
  `);
  const transaction=fn=>{db.exec('BEGIN IMMEDIATE');try{let v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e}};
  function user(id){const u=db.prepare('SELECT id,email,name,profile FROM users WHERE id=?').get(id);return u?{...u,profile:JSON.parse(u.profile)}:null}
  function issue(id){const token=randomBytes(32).toString('base64url'); db.prepare('INSERT INTO tokens VALUES(?,?,?)').run(digest(token),id,Date.now()+7*86400000);return {token,user:user(id)};}
  function create(raw,evalUser=false){
    const email=evalUser?null:String(raw.email||'').trim().toLowerCase();
    const name=evalUser?'Guest':String(raw.name||'').trim().slice(0,80);
    const pw=String(raw.password||'');
    if(!evalUser){assert(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)&&email.length<=254,'INVALID_EMAIL','Enter a valid email.');assert(name,'INVALID_NAME','Enter your name.');assert(pw.length>=8&&pw.length<=128,'INVALID_PASSWORD','Password must be 8–128 characters.');assert(!db.prepare('SELECT id FROM users WHERE email=?').get(email),'EMAIL_EXISTS','Account already exists.',409)}
    const salt=randomBytes(16).toString('hex'), hash=evalUser?null:salt+':'+scryptSync(pw,salt,64).toString('hex');
    const id=randomUUID(), p=profile(raw.profile||raw);
    return transaction(()=>{db.prepare('INSERT INTO users VALUES(?,?,?,?,?)').run(id,email,name,hash,JSON.stringify(p));db.prepare('INSERT INTO carts VALUES(?,?,0)').run(id,'[]');return issue(id)});
  }
  function login(raw){const u=db.prepare('SELECT * FROM users WHERE email=?').get(String(raw.email||'').trim().toLowerCase());
    const pw=String(raw.password||''); assert(pw.length<=128,'INVALID_LOGIN','Incorrect email or password.',401);
    const [salt,hash]=(u?.password||'00000000000000000000000000000000:'+ '0'.repeat(128)).split(':');
    const good=timingSafeEqual(scryptSync(pw,salt,64),Buffer.from(hash,'hex'));
    assert(u&&good,'INVALID_LOGIN','Incorrect email or password.',401);return issue(u.id);
  }
  function authenticate(header){const token=/^Bearer (\S+)$/i.exec(header||'')?.[1];assert(token&&token.length<=128,'UNAUTHORIZED','Bearer token required.',401);const t=db.prepare('SELECT user_id FROM tokens WHERE hash=? AND expires>?').get(digest(token),Date.now());assert(t,'UNAUTHORIZED','Invalid or expired token.',401);return user(t.user_id)}
  function cart(id){const c=db.prepare('SELECT * FROM carts WHERE user_id=?').get(id);return {items:JSON.parse(c.items),revision:c.revision}}
  function saveCart(id,items){db.prepare('UPDATE carts SET items=?,revision=revision+1 WHERE user_id=?').run(JSON.stringify(items),id);db.prepare('DELETE FROM confirmations WHERE user_id=?').run(id);}
  function setProfile(id,raw){return transaction(()=>{const p=profile(raw,user(id).profile);db.prepare('UPDATE users SET profile=? WHERE id=?').run(JSON.stringify(p),id);saveCart(id,[]);db.prepare('DELETE FROM sessions WHERE user_id=?').run(id);return user(id)})}
  function state(id){let s=db.prepare('SELECT state FROM sessions WHERE user_id=?').get(id);return s?JSON.parse(s.state):{history:[],constraints:{},pending:null}}
  function saveState(id,s){db.prepare('INSERT INTO sessions VALUES(?,?) ON CONFLICT(user_id) DO UPDATE SET state=excluded.state').run(id,JSON.stringify(s))}
  return {db,transaction,user,issue,create,login,authenticate,cart,saveCart,setProfile,state,saveState,logout:header=>{const token=/^Bearer (\S+)$/i.exec(header||'')?.[1];if(token)db.prepare('DELETE FROM tokens WHERE hash=?').run(digest(token))}};
}
