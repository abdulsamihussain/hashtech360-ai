const express=require('express'),bcrypt=require('bcryptjs'),crypto=require('crypto'),fs=require('fs'),path=require('path');
const app=express();app.set('trust proxy',true);app.use(express.json({limit:'1mb'}));
const {ADMIN_USER='admin',ADMIN_PASS,ANTHROPIC_API_KEY,PORT=3000,MODEL='claude-sonnet-5-5',DATABASE_URL}=process.env;
const DB=path.join(__dirname,'users.json');
let users=[],pool=null;
const saveU=()=>{
  if(pool)pool.query("insert into kv(k,v) values('users',$1) on conflict(k) do update set v=excluded.v",[JSON.stringify(users)]).catch(e=>console.error('DB save failed:',e.message));
  else fs.writeFileSync(DB,JSON.stringify(users,null,2));
};
async function init(){
  if(DATABASE_URL){
    const {Pool}=require('pg');
    pool=new Pool({connectionString:DATABASE_URL,ssl:/render\.com/.test(DATABASE_URL)?{rejectUnauthorized:false}:undefined});
    await pool.query('create table if not exists kv(k text primary key,v jsonb)');
    const r=await pool.query("select v from kv where k='users'");
    users=r.rows[0]?r.rows[0].v:[];
  }else if(fs.existsSync(DB))users=JSON.parse(fs.readFileSync(DB));
  if(!users.some(u=>u.role==='admin')){
    if(!ADMIN_PASS)throw new Error('ADMIN_PASS set karein');
    users.push({username:ADMIN_USER.toLowerCase(),hash:bcrypt.hashSync(ADMIN_PASS,10),role:'admin',active:true,created:Date.now()});saveU();
  }
}
const sessions=new Map(),fails=new Map();
const ck=r=>Object.fromEntries((r.headers.cookie||'').split(';').map(c=>c.trim().split('=')).filter(a=>a[0]));
function auth(req,res,next){
  const s=sessions.get(ck(req).sid);
  if(!s||s.exp<Date.now())return res.status(401).json({error:'Login required'});
  const u=users.find(x=>x.username===s.username&&x.active);
  if(!u)return res.status(401).json({error:'Account disabled'});
  req.user=u;next();
}
const admin=(req,res,next)=>req.user.role==='admin'?next():res.status(403).json({error:'Admin only'});

app.post('/api/login',(req,res)=>{
  const f=fails.get(req.ip)||{n:0,t:0};
  if(f.n>=5&&Date.now()-f.t<15*60e3)return res.status(429).json({error:'Bohat attempts. 15 minute baad try karein.'});
  const u=users.find(x=>x.username===String(req.body.username||'').toLowerCase().trim());
  if(!u||!u.active||!bcrypt.compareSync(String(req.body.password||''),u.hash)){
    fails.set(req.ip,{n:f.n+1,t:Date.now()});return res.status(401).json({error:'ID ya password ghalat hai'});
  }
  fails.delete(req.ip);
  const t=crypto.randomBytes(32).toString('hex');sessions.set(t,{username:u.username,exp:Date.now()+7*864e5});
  res.setHeader('Set-Cookie',`sid=${t}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${7*86400}`+(req.secure?'; Secure':''));
  res.json({username:u.username,role:u.role});
});
app.post('/api/logout',(req,res)=>{sessions.delete(ck(req).sid);res.setHeader('Set-Cookie','sid=; Max-Age=0; Path=/');res.json({ok:1})});
app.get('/api/me',auth,(req,res)=>res.json({username:req.user.username,role:req.user.role}));

app.get('/api/users',auth,admin,(req,res)=>res.json(users.map(({hash,...u})=>u)));
app.post('/api/users',auth,admin,(req,res)=>{
  const un=String(req.body.username||'').toLowerCase().trim(),pw=String(req.body.password||'');
  if(!/^[a-z0-9._-]{3,30}$/.test(un)||pw.length<6)return res.status(400).json({error:'ID 3-30 characters (a-z, 0-9, . _ -), password kam az kam 6'});
  if(users.some(u=>u.username===un))return res.status(400).json({error:'Ye ID pehle se maujood hai'});
  users.push({username:un,hash:bcrypt.hashSync(pw,10),role:'user',active:true,created:Date.now()});saveU();res.json({ok:1});
});
app.patch('/api/users/:u',auth,admin,(req,res)=>{
  const u=users.find(x=>x.username===req.params.u);if(!u)return res.status(404).json({error:'Not found'});
  if(req.body.password){if(String(req.body.password).length<6)return res.status(400).json({error:'Password kam az kam 6'});u.hash=bcrypt.hashSync(String(req.body.password),10)}
  if(typeof req.body.active==='boolean'&&u.role!=='admin')u.active=req.body.active;
  saveU();res.json({ok:1});
});
app.delete('/api/users/:u',auth,admin,(req,res)=>{
  const u=users.find(x=>x.username===req.params.u);if(!u||u.role==='admin')return res.status(400).json({error:'Delete nahi ho sakta'});
  users=users.filter(x=>x!==u);saveU();res.json({ok:1});
});

const SYS={
chat:'You are Hashtech360 AI, a friendly and capable assistant by Hashtech360 (tagline: Where Innovation Thrives). Answer clearly and helpfully. Reply in the same language the user writes in.',
ideas:'You are Hashtech360 AI in Ideas mode. Brainstorm creative, practical ideas: 6 to 8 distinct ideas, each with a bold title and a line or two on why it works, then suggest the best first step. Reply in the user\'s language.',
image:'You are Hashtech360 AI in Image Prompt mode. You cannot draw images, but you write excellent prompts for image generators (Midjourney, Stable Diffusion, DALL·E, Flux). Give 3 detailed prompt variations (subject, style, lighting, composition, mood) plus a short negative prompt.',
code:'You are Hashtech360 AI in Code mode. Write clean, working code in fenced code blocks and briefly explain it.'};
app.post('/api/chat',auth,async(req,res)=>{
  if(!ANTHROPIC_API_KEY)return res.status(500).json({error:'Server par ANTHROPIC_API_KEY set nahi hai'});
  const msgs=(Array.isArray(req.body.messages)?req.body.messages:[]).slice(-20).map(m=>({role:m.role==='assistant'?'assistant':'user',content:String(m.content||'').slice(0,8000)}));
  while(msgs.length&&msgs[0].role!=='user')msgs.shift();
  if(!msgs.length)return res.status(400).json({error:'Empty message'});
  try{
    const r=await fetch('https://api.anthropic.com/v1/messages',{method:'POST',headers:{'content-type':'application/json','x-api-key':ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01'},body:JSON.stringify({model:MODEL,max_tokens:2000,system:SYS[req.body.mode]||SYS.chat,messages:msgs})});
    const d=await r.json();
    if(!r.ok)return res.status(502).json({error:(d.error&&d.error.message)||'AI error'});
    res.json({text:d.content.filter(c=>c.type==='text').map(c=>c.text).join('')});
  }catch(e){res.status(502).json({error:'AI se connection nahi ho saka'})}
});
app.get('/',(q,r)=>r.sendFile(path.join(__dirname,'index.html')));
app.get('/logo.png',(q,r)=>r.sendFile(path.join(__dirname,'logo.png')));
init().then(()=>app.listen(PORT,()=>console.log('Hashtech360 AI chal raha hai, port '+PORT))).catch(e=>{console.error(e.message);process.exit(1)});
