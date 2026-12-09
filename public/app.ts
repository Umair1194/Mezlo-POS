import { mountModules, roles } from './modules.js'
type Data = Record<string, any>
type CartItem = {id:string; quantity:number; modifiers:Record<string,string>; note:string; label:string; unit:number}
const root = document.querySelector<HTMLElement>('#app')!
const modal = document.querySelector<HTMLDialogElement>('#modal')!
const notice = document.querySelector<HTMLElement>('#notice')!
const publicRoute = location.pathname.match(/^\/(shop|kiosk|order|receipt)\/([\w-]+)$/)
const guestToken = location.pathname.startsWith('/g/') ? location.pathname.split('/')[2] : null
const qr = guestToken ? '/api/guest/'+encodeURIComponent(guestToken) : ''
const nav = [
  ['pos','Floor plan','floor'],['kitchen','Kitchen display','kitchen'],['menu','Menu','menu'],
  ['channels','Order channels','bag'],['bookings','Reservations','clock'],['customers','Guests','people'],
  ['inventory','Inventory','inventory'],['reports','Reports','chart'],['finance','Finance','cash'],
  ['settings','Settings','gear'],['admin','Platform','shield']
]
const paths: Record<string,string> = {
  floor:'<rect x="3.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.4"/>',
  kitchen:'<path d="M4 12h16v6H4zM8 12V8a4 4 0 1 1 8 0v4m-7 6v3m6-3v3M2 12h20"/>',
  menu:'<path d="M5 3h14v18H5zM8 8h8m-8 4h8m-8 4h5"/>',
  chart:'<path d="M3 4v16h18M7 15l4-5 4 2 5-6"/>',
  gear:'<circle cx="12" cy="12" r="3"/><path d="M9 3h6l.6 2.6 2.2 1.3 2.6-.7 2 3.5-1.9 1.9v2.7l1.9 1.9-2 3.5-2.6-.7-2.2 1.3L15 22H9l-.6-2.7-2.2-1.3-2.6.7-2-3.5 1.9-1.9v-2.7L1.6 9.7l2-3.5 2.6.7 2.2-1.3z"/>',
  shield:'<path d="m12 3 8 3v6c0 4.4-3.6 7-8 9-4.4-2-8-4.6-8-9V6zM9 12l2 2 4-4"/>',
  plus:'<path d="M12 5v14M5 12h14"/>', down:'<path d="m6 9 6 6 6-6"/>',
  right:'<path d="m9 6 6 6-6 6"/>', close:'<path d="m6 6 12 12M18 6 6 18"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3 2"/>',
  people:'<circle cx="9" cy="8" r="3"/><path d="M3 20v-2a6 6 0 0 1 12 0v2M16 5a3 3 0 0 1 0 6m2 3a5 5 0 0 1 3 4v2"/>',
  receipt:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2zM8 8h8m-8 4h8m-8 4h4"/>',
  cash:'<rect x="3" y="6" width="18" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h1m10 0h1"/>',
  check:'<path d="m5 12 4 4L19 6"/>',
  dots:'<circle cx="5" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/>',
  logout:'<path d="M10 4H4v16h6m4-13 5 5-5 5m-6-5h11"/>',
  qr:'<rect x="3" y="3" width="6" height="6" rx="1"/><rect x="15" y="3" width="6" height="6" rx="1"/><rect x="3" y="15" width="6" height="6" rx="1"/><path d="M15 15h2v3h4m-6 3v-3m6-3v-1"/>',
  print:'<path d="M6 9V3h12v6M6 17H3V9h18v8h-3m-12-3h12v7H6zM6 12h1"/>',
  bag:'<path d="M5 8h14l2 12H3zM9 9V6a3 3 0 0 1 6 0v3"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l2 2m10 10 2 2m0-14-2 2M7 17l-2 2"/>',
  inventory:'<path d="m3 7 9-4 9 4v10l-9 4-9-4zM3 7l9 4 9-4m-9 4v10m-5-16 9 4"/>',
}
const icon = (name:string, size=19) => '<svg aria-hidden="true" width="'+size+'" height="'+size+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round">'+(paths[name]||paths.floor)+'</svg>'
const safe = (x:unknown) => String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!))
const money = (x:number) => '₨ '+new Intl.NumberFormat('en-PK',{maximumFractionDigits:2}).format((x||0)/100)
const mins = (stamp:number) => Math.max(0,Math.floor((Date.now()-stamp)/60000))+' min'
const clock = (stamp:number) => new Intl.DateTimeFormat('en-PK',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Karachi'}).format(stamp)
const day = (stamp:number) => new Intl.DateTimeFormat('en-PK',{month:'short',day:'numeric',weekday:'short',timeZone:'Asia/Karachi'}).format(stamp)
const newKey = () => globalThis.crypto.randomUUID?.() ?? [...globalThis.crypto.getRandomValues(new Uint8Array(20))].map(x=>x.toString(16).padStart(2,'0')).join('')
const statusNames:Data = {available:'Available',waiting:'Open',preparing:'In kitchen',ready:'Ready',served:'Served',paid:'Paid',confirmed:'Confirmed',pending:'Pending',failed:'Failed',expired:'Expired'}
const locales:Data = {menu:['Menu','مینو'],bill:['Bill','بل'],join:['Join table','میز میں شامل ہوں'],pay:['Pay at the counter','کاؤنٹر پر ادائیگی کریں'],unavailable:['Ask staff to open this table.','میز کھولنے کے لیے عملے سے کہیں۔'],order:['Place order','آرڈر دیں'],cart:['Your order','آپ کا آرڈر'],sold:['Sold out','دستیاب نہیں'],balance:['Balance due','باقی رقم'],starter:['Order from your table','اپنی میز سے آرڈر کریں'],ask:['If the order is not confirmed, ask staff for help.','اگر آرڈر کی تصدیق نہیں ہوئی تو عملے سے مدد لیں۔'],code:['Table code','میز کا کوڈ'],total:['Total','کل رقم'],placed:['Order sent to the kitchen.','آرڈر کچن میں بھیج دیا گیا ہے۔'],close:['Close','بند کریں'],empty:['No items on this bill yet.','ابھی بل میں کوئی آئٹم نہیں۔']}
let language = localStorage.getItem('qr-language')==='ur'?1:0
const guestMode=()=>Boolean(guestToken||publicRoute)
const tr = (key:string) => locales[key]?.[language] ?? key
let state:Data|null=null
let guest:Data|null=null
let useDemo=false
let hostedDemo=false
let page=location.pathname.split('/')[1]||'pos'
let subpage=location.pathname.split('/')[2]||''
let selected='t04'
let takeaway:string|null=null
let filter='All tables'
let tab=subpage==='handheld'?'checks':'floor'
let station='all'
let category='All items'
let guestTab='menu'
let cart:CartItem[]=[]
let modalType=''
let forceOffline=false
let busy=false
let eventStream:EventSource|null=null
let timer:number|undefined
let paymentId:string|null=null
let needsRefresh=false
let modalForm:(data:FormData)=>Promise<void>|void
let installPrompt: (Event&{prompt:()=>Promise<void>})|null=null
let alertTimer:number
let ambiguous = new Map<string,string>()
const queueName = 'qr-table-order-queue'
const cacheName = 'qr-table-offline'
const read = (key:string,fallback:any) => {try{return JSON.parse(localStorage.getItem(key)||'null')??fallback}catch{return fallback}}
const queue = ():Data[] => read(queueName,[])
const setQueue = (items:Data[]) => localStorage.setItem(queueName,JSON.stringify(items))
const canCash = () => ['owner','manager','cashier'].includes(state?.actor.role)
const isManager = () => ['owner','manager'].includes(state?.actor.role)
const branchQueue = () => queue().filter(q=>q.branch===state?.actor.branch&&q.actor===state?.actor.id)
function announce(message:string, error=false) {
  notice.className=error?'error':''
  notice.textContent=message
  clearTimeout(alertTimer)
  alertTimer=window.setTimeout(()=>{notice.textContent=''},4100)
}
class HttpError extends Error {
  status:number
  constructor(status:number,message:string){super(message);this.status=status}
}
async function api(url:string, data?:Data) {
  const result=await fetch(url,{cache:'no-store',...(data?{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)}:{})})
  const payload=await result.json()
  if(!result.ok) throw new HttpError(result.status,payload.error)
  return payload
}
function toggleOnline(offline:boolean) {
  forceOffline=offline
  document.body.classList.toggle('offline',offline)
}
async function refresh(renderView=true) {
  try {
    if(guestToken) {
      const old=guest?.bill?.check.id
      guest=await api(qr)
      if(old && guest.bill?.check.id!==old) {cart=[];paymentId=null; if(modal.open)modal.close()}
    } else {
      state=await api('/api/state')
      const {branch,actor,stations,tables,checks,menu,demo}=state!
      if(actor.role!=='kitchen') localStorage.setItem(cacheName,JSON.stringify({branch,actor,stations,tables,menu,demo,cachedAt:Date.now(),checks:checks.map((b:Data)=>({check:{id:b.check.id,table_id:b.check.table_id,kind:b.check.kind,opened:b.check.opened,covers:b.check.covers},lines:[],payments:[],subtotal:0,tax:0,total:0,discount:0,balance:0,held:0}))}))
    }
    toggleOnline(false)
  } catch (e) {
    if(e instanceof HttpError&&e.status===401&&!guestToken) {state=null;eventStream?.close();eventStream=null;localStorage.removeItem(cacheName)}
    else if(e instanceof TypeError) {
      if(!guestToken&&!state) {
        const saved=read(cacheName,null)
        if(saved?.cachedAt>Date.now()-8*3600000) state=saved
      }
      toggleOnline(true)
    } else if(guestToken) {announce((e as Error).message,true);guest=null}
    else throw e
  }
  if(renderView) render()
}
async function submitAction(data:Data, options:Data={}) {
  const endpoint=guestToken?qr+'/action':'/api/action'
  const fingerprint=JSON.stringify(data)
  const key=options.key||ambiguous.get(fingerprint)||newKey()
  ambiguous.set(fingerprint,key)
  try {
    const out=await api(endpoint,{...data,key})
    ambiguous.delete(fingerprint)
    return out
  } catch(error) {
    if(error instanceof HttpError && error.status<500) ambiguous.delete(fingerprint)
    if(!guestToken&&data.action==='order'&&error instanceof TypeError&&state) {
      const items=queue()
      if(!items.some(q=>q.key===key)) {
        items.push({key,branch:state.actor.branch,actor:state.actor.id,at:Date.now(),data,status:'waiting'})
        setQueue(items)
      }
      ambiguous.delete(fingerprint)
      toggleOnline(true)
      return {queued:true}
    }
    throw error
  }
}
let syncing=false
async function syncQueue() {
  if(!state||guestToken||syncing||forceOffline) return
  syncing=true
  try {
    for(const item of branchQueue().filter(q=>q.status==='waiting')) {
      try {
        await api('/api/action',{...item.data,key:item.key})
        setQueue(queue().filter(q=>q.key!==item.key))
        announce('Queued order sent to the kitchen.')
      } catch(error) {
        if(error instanceof TypeError) {toggleOnline(true); break}
        setQueue(queue().map(q=>q.key===item.key?{...q,status:'review',error:(error as Error).message}:q))
      }
    }
  } finally {syncing=false}
}
function listen() {
  if(!state||guestToken||eventStream||hostedDemo) return
  eventStream=new EventSource('/api/events')
  eventStream.addEventListener('change',()=>{
    if(busy||modal.open) {needsRefresh=true;return}
    void refresh().catch(()=>{})
  })
  eventStream.addEventListener('open',async()=>{await refresh(!modal.open); if(!busy) await syncQueue()})
}
function badge(status:string) {return '<span class="badge '+safe(status)+'"><i></i>'+safe(statusNames[status]||status)+'</span>'}
function button(text:string, action:string, style='secondary', name?:string, attrs='') {return '<button type="button" class="btn '+style+'" data-action="'+safe(action)+'" '+attrs+'>'+(name?icon(name,17):'')+'<span>'+safe(text)+'</span></button>'}
function labelFor(b:Data) {return b.check.table_label||state?.tables?.find((t:Data)=>t.id===b.check.table_id)?.label||null}
function activeBill() {return state?.checks?.find((b:Data)=>takeaway?b.check.id===takeaway:b.check.table_id===selected)}
function tableStatus(b:Data|undefined) {
  if(!b) return 'available'
  if(b.total&&b.balance===0) return 'paid'
  const tickets=state?.tickets?.filter((t:Data)=>t.check_id===b.check.id)||[]
  if(tickets.some((t:Data)=>t.status==='preparing')) return 'preparing'
  if(tickets.some((t:Data)=>t.status==='waiting')||!tickets.length) return 'waiting'
  if(tickets.every((t:Data)=>t.status==='served')) return 'served'
  return 'ready'
}
function render() {
  root.removeAttribute('aria-busy')
  document.documentElement.lang=guestMode()&&language?'ur':'en'
  document.documentElement.dir=guestMode()&&language?'rtl':'ltr'
  document.body.classList.toggle('guest-page',Boolean(guestToken||publicRoute))
  if(publicRoute) {renderPublic();return}
  if(guestToken) {renderGuest();return}
  if(!state) {renderLogin();return}
  const mainRights:Data={owner:['pos','kitchen','menu','reports'],manager:['pos','kitchen','menu','reports'],server:['pos','kitchen','menu'],cashier:['pos','kitchen','menu','reports'],kitchen:['kitchen'],finance:['reports']}
  const allowed=nav.map(n=>n[0]).filter(name=>(mainRights[state!.actor.role]||[]).includes(name)||modules.has(name)&&modules.allowed(name))
  if(!allowed.includes(page)) {page=allowed[0]||'pos';subpage='';history.replaceState({},'','/'+page)}
  const shift=state.shifts?.[0]
  const side='<aside class="sidebar"><a class="brand" href="/pos" data-page="pos" aria-label="QR Table home"><img src="/icon.png" alt=""><span>QR<span class="brand-accent">Table</span><small>RESTAURANT POS</small></span></a><button class="branch" data-action="workspace" aria-label="Restaurant workspace"><span class="branch-icon">'+icon('floor',17)+'</span><span><strong>'+safe(state.branch.organization)+'</strong><small>'+safe(state.branch.name)+'</small></span>'+icon('down',15)+'</button><div class="nav-label">WORKSPACE</div><nav>'+nav.filter(n=>allowed.includes(n[0])).map(([key,title,img])=>'<a href="/'+key+'" data-page="'+key+'" '+(page===key?'aria-current="page"':'')+'>'+icon(img)+'<span>'+title+'</span>'+(page===key?'<i></i>':'')+'</a>').join('')+'</nav><div class="account"><button class="user" data-action="account" aria-label="Account for '+safe(state.actor.name)+'"><span class="avatar">'+safe(state.actor.name.split(' ').map((x:string)=>x[0]).slice(0,2).join(''))+'</span><span><strong>'+safe(state.actor.name)+'</strong><small>'+safe(state.actor.role)+'</small></span>'+icon('dots',18)+'</button></div></aside>'
  const header='<header class="topbar"><div class="crumb"><span>Workspace</span>'+icon('right',13)+'<strong>'+safe(nav.find(n=>n[0]===page)?.[1]||'Floor plan')+'</strong></div><div class="top-actions"><span class="today">'+icon('clock',16)+safe(day(Date.now()))+'</span><span class="connection"><i></i>'+ (forceOffline?'Offline':'Live')+'</span>'+button(branchQueue().length?'Sync queue ('+branchQueue().length+')':'Shift '+(shift&&!shift.shift.closed?'open':'details'),branchQueue().length?'queue':'goReports','top-button',branchQueue().length?'receipt':'sun')+'</div></header>'
  const content=page==='pos'?floor():page==='kitchen'?kitchen():page==='menu'?staffMenu():page==='reports'?reports():modules.page(page,subpage,settings)
  root.innerHTML='<div class="workspace">'+side+'<section class="shell">'+header+(hostedDemo?'<div class="hosted-banner">Shared demo. Use sample orders and payments only.</div>':'')+(forceOffline?'<div class="offline-banner">Connection lost. Staff orders can be queued for open checks. Payment requires a connection.</div>':'')+'<div class="stage">'+content+'</div></section></div>'
}

function renderLogin() {
  root.innerHTML='<section class="login"><div class="login-card"><img class="login-mark" src="/icon.png" alt=""><h1>Welcome to QR Table</h1><p>Sign in to your restaurant workspace.</p><form data-form="login"><label>Username<input name="username" autocomplete="username" required></label><label>Password<input type="password" name="password" autocomplete="current-password" required></label><button class="btn primary">Sign in</button></form>'+(useDemo?'<div class="demo-login"><strong>Try a demo role</strong><p>Shared workspace for sample data.</p>'+roles.map(role=>button(role,'loginDemo','secondary',undefined,'data-id="'+role+'"')).join('')+'</div>':'')+'</div></section>'
}
function floor() {
  const tables=(state!.tables||[]).filter((t:Data)=>t.active!==0)
  const checks=state!.checks||[]
  const shifts=state!.shifts||[]
  const cur=shifts[0]
  const open=checks.length
  const kitchenCount = state!.tickets.filter((t:Data)=>['waiting','preparing'].includes(t.status)).length
  const metrics = [
    ['Active tables',checks.filter((b:Data)=>b.check.table_id).length+' / '+tables.length,'floor','lilac'],
    ['Open checks',open,'receipt','peach'],
    ['Kitchen tickets',kitchenCount,'kitchen','mint'],
    ['Shift sales',cur?money(cur.gross):'—','chart','yellow']
  ]
  const zones=[...new Set<string>(tables.map((t:Data)=>t.zone))]
  const visible=tables.filter((t:Data)=>filter==='All tables'||filter===t.zone)
  const current=activeBill()
  const chosen=tables.find((t:Data)=>t.id===selected)
  const card=(table:Data)=>{
    const b=checks.find((r:Data)=>r.check.table_id===table.id)
    const status=tableStatus(b)
    return '<button class="table-card '+status+(selected===table.id&&!takeaway?' selected':'')+'" data-action="selectTable" data-id="'+safe(table.id)+'" aria-pressed="'+String(selected===table.id&&!takeaway)+'"><span class="table-top"><span class="table-number">'+safe(table.label)+'</span><span class="table-person">'+icon('people',15)+safe(b?.check.covers??table.seats)+'</span></span><span class="table-bottom">'+badge(status)+'<span>'+ (b?mins(b.check.opened):'')+'</span></span></button>'
  }
  return '<div class="page-heading"><div><div class="eyebrow"><i></i> FRONT OF HOUSE</div><h1>Floor plan<span>.</span></h1><p>Manage tables, keep orders moving, and close checks.</p></div><div class="page-actions">'+button('Handheld view','handheld','secondary','menu')+button('Takeaway','takeaway','secondary','bag')+button('Open table','openPicker','primary','plus')+'</div></div>'+
    '<div class="metrics">'+metrics.map(([name,value,img,color])=>'<div class="metric"><div class="metric-icon '+color+'">'+icon(String(img),20)+'</div><div><span>'+name+'</span><strong>'+safe(value)+'</strong></div></div>').join('')+'</div>'+
    '<div class="floor-layout"><section class="floor-panel"><div class="panel-head"><div class="tabs"><button data-action="floorTab" data-id="floor" class="'+(tab==='floor'?'active':'')+'">Tables</button><button data-action="floorTab" data-id="checks" class="'+(tab==='checks'?'active':'')+'">Open checks <small>'+open+'</small></button></div><label class="filter"><span class="sr-only">Floor area</span><select id="zone"><option>All tables</option>'+zones.map(z=>'<option '+(z===filter?'selected':'')+'>'+safe(z)+'</option>').join('')+'</select></label></div>'+
    (tab==='floor'?'<div class="floor-content">'+zones.filter(z=>filter==='All tables'||filter===z).map(z=>'<div class="floor-zone"><h2>'+safe(z)+' <span>'+visible.filter((t:Data)=>t.zone===z).length+' tables</span></h2><div class="tables">'+visible.filter((t:Data)=>t.zone===z).map(card).join('')+'</div></div>').join('')+(tables.length?'':'<p class="empty">Add a table in Settings to start service.</p>')+'</div><div class="legend">'+['available','waiting','preparing','ready','served','paid'].map(badge).join('')+'</div>':'<div class="list">'+checks.map((b:Data)=>'<button class="list-row" data-action="selectCheck" data-id="'+safe(b.check.id)+'"><strong>'+ (labelFor(b)?'Table '+safe(labelFor(b)):'Takeaway')+'</strong>'+badge(tableStatus(b))+'<span>'+money(b.balance)+'</span>'+icon('right',16)+'</button>').join('')+(checks.length?'':'<p class="empty">No open checks.</p>')+'</div>')+
    '</section>'+checkPanel(current,chosen)+'</div>'
}
function checkPanel(b:Data|undefined,t:Data|undefined) {
  const title=takeaway?'Takeaway':t?'Table '+t.label:'Select a table'
  const header='<div class="check-head"><span class="check-icon">'+icon('receipt',22)+'</span><div><h2>'+safe(title)+'</h2><p>'+ (b?'<span>'+icon('people',15)+b.check.covers+' guests</span><span>'+icon('clock',15)+mins(b.check.opened)+'</span>':safe(t?.zone||'Choose a table on the floor plan'))+'</p></div>'+(t||b?'<button class="icon-button" aria-label="Table and check options" data-action="checkOptions">'+icon('dots',20)+'</button>':'')+'</div>'
  if(!b) return '<section class="check-panel">'+header+'<div class="empty check-empty">'+icon('receipt',36)+'<h3>'+(t?'This table is available':'No table selected')+'</h3>'+(t?button('Open table','openSelected','primary','plus'):'')+'</div></section>'
  const lines = b.lines.filter((x:Data)=>!x.voided)
  const entries=lines.map((l:Data)=>'<div class="check-item"><span class="qty">'+l.quantity+'×</span><div><strong>'+safe(l.label)+'</strong><small>'+safe([...(l.modifiers||[]),l.note].filter(Boolean).join(' · '))+'</small></div><b>'+money(l.quantity*l.unit)+'</b></div>').join('')
  return '<section class="check-panel">'+header+'<div class="check-body"><div class="check-sub"><strong>Current check</strong><span>'+lines.reduce((s:number,l:Data)=>s+l.quantity,0)+' items</span></div><div class="check-lines">'+(entries||'<p class="empty">Add menu items to this check.</p>')+'</div>'+button('Add items','order','add-items','plus')+'</div><div class="check-total"><div><span>Subtotal</span><span>'+money(b.subtotal)+'</span></div>'+(b.discount?'<div><span>Discount</span><span>−'+money(b.discount)+'</span></div>':'')+(b.serviceFee?'<div><span>Delivery</span><span>'+money(b.serviceFee)+'</span></div>':'')+'<div><span>Tax ('+(b.check.rate/100)+'%)</span><span>'+money(b.tax)+'</span></div>'+(b.paid?'<div><span>Paid</span><span>'+money(b.paid)+'</span></div>':'')+(b.held?'<div><span>Pending</span><span>'+money(b.held)+'</span></div>':'')+'<div class="due"><strong>Balance due</strong><strong>'+money(b.balance)+'</strong></div>'+(canCash()?(b.balance?button('Take payment','pay','primary block','cash'):button('Close check','closeCheck','primary block','check')):'')+'</div></section>'
}

function heading(kicker:string,title:string,copy:string,actions='') {
  return '<div class="page-heading"><div><div class="eyebrow"><i></i> '+safe(kicker)+'</div><h1>'+safe(title)+'<span>.</span></h1><p>'+safe(copy)+'</p></div><div class="page-actions">'+actions+'</div></div>'
}
function kitchen() {
  const tickets=state!.tickets.filter((t:Data)=>station==='all'||t.station_id===station)
  return heading('BACK OF HOUSE','Kitchen display','Track orders by station and update the floor when a dish is ready.')+
  '<div class="chips">'+[['all','All stations'],...state!.stations.filter((s:Data)=>s.active!==0).map((s:Data)=>[s.id,s.name])].map(([key,name])=>button(name,'station',key===station?'primary':'secondary',undefined,'data-id="'+safe(key)+'"')).join('')+'</div>'+
  '<div class="kitchen-grid">'+['waiting','preparing','ready','served'].map(status=>'<section class="kitchen-lane"><header>'+badge(status)+'<span>'+tickets.filter((t:Data)=>t.status===status).length+'</span></header>'+
  tickets.filter((t:Data)=>t.status===status).map((t:Data)=>'<article class="ticket"><div class="ticket-top"><div><small>'+safe(t.station)+'</small><h2>'+ (t.table_label?'Table '+safe(t.table_label):'Takeaway')+'</h2></div><span>'+mins(t.created)+'</span></div><p>'+safe(t.source==='guest'?'QR order':'Staff order')+'</p><ul>'+t.items.map((l:Data)=>'<li class="'+(l.voided?'voided':'')+'"><b>'+l.quantity+'× '+safe(l.label)+'</b>'+(l.voided?'<span>Voided</span>':'')+'<small>'+safe([...l.modifiers,l.note].filter(Boolean).join(' · '))+'</small></li>').join('')+'</ul><div class="ticket-actions">'+button('Print','ticketPrint','secondary','print','data-id="'+safe(t.id)+'"')+(status==='served'?'':button(({waiting:'Start prep',preparing:'Mark ready',ready:'Mark served'} as Data)[status],'ticketNext','primary',undefined,'data-id="'+safe(t.id)+'"'))+'</div></article>').join('')+'</section>').join('')+'</div>'
}
function staffMenu() {
  return heading('CATALOGUE','Menu','Manage availability and the items diners see on the table menu.',isManager()?button('Add item','menuAdd','primary','plus'):'')+
  '<div class="tile-grid">'+(state!.menu||[]).map((m:Data)=>'<article class="info-card"><div class="tile-top"><span class="eyebrow">'+safe(m.category)+'</span>'+badge(m.available?(m.published?'published':'draft'):'sold out')+'</div><h2>'+safe(m.en)+'</h2><p lang="ur">'+safe(m.ur)+'</p><p>'+safe(m.description)+'</p><div class="tile-bottom"><strong>'+money(m.price)+'</strong>'+(isManager()?button('Edit','menuEdit','secondary',undefined,'data-id="'+m.id+'"')+button(m.available?'Mark sold out':'Make available','menuToggle','secondary',undefined,'data-id="'+m.id+'"'):'')+'</div></article>').join('')+'</div>'
}
function reports() {
  const view=state!.shifts?.[0]
  const details=view?'<div class="tile-grid report-tiles">'+[['Gross sales',money(view.gross)],['Expected cash',money(view.expected)],['Taxes',money(view.tax)],['Tips',money(view.tips)],['Discounts',money(view.discount)],['Refunds',money(view.refunds)],['Closed checks',view.count]].map(([k,v])=>'<article class="info-card"><p>'+k+'</p><h2>'+safe(v)+'</h2></article>').join('')+'</div><div class="settings-grid"><section class="info-card"><h2>Payment methods</h2>'+['cash','terminal','demo'].map(m=>'<div class="data-row"><span>'+safe(methodName(m))+'</span><strong>'+money(view.totals.find((p:Data)=>p.method===m)?.total||0)+'</strong></div>').join('')+'</section><section class="info-card"><h2>Shift record</h2><div class="data-row"><span>Opened</span><strong>'+clock(view.shift.opened)+'</strong></div><div class="data-row"><span>Opening cash</span><strong>'+money(view.shift.opening_cash)+'</strong></div><div class="data-row"><span>Counted cash</span><strong>'+(view.shift.counted_cash===null?'—':money(view.shift.counted_cash))+'</strong></div><div class="data-row"><span>Cash variance</span><strong>'+(view.variance===null?'—':money(view.variance))+'</strong></div></section></div>':'<div class="info-card empty">Open a shift to start tracking sales.</div>'
  return heading('RESTAURANT OPERATIONS','Shift report','Compare recorded tenders with cash counted at shift close.',canCash()?button(view&&!view.shift.closed?'Close shift':'Open shift',view&&!view.shift.closed?'shiftClose':'shiftOpen','primary','cash'):'')+details+
  '<section class="info-card report-checks"><h2>Closed checks</h2>'+(state!.closed||[]).map((b:Data)=>'<div class="data-row"><div><strong>'+ (labelFor(b)?'Table '+safe(labelFor(b)):'Takeaway')+'</strong><small>'+safe(day(b.check.closed))+' · '+clock(b.check.closed)+'</small></div><span>'+money(b.adjustedTotal)+'</span><div>'+button('Receipt','receipt','secondary','receipt','data-id="'+b.check.id+'"')+button('Share','receiptShare','secondary',undefined,'data-id="'+b.check.id+'"')+(isManager()&&b.payments.length?button('Refund','refund','secondary',undefined,'data-id="'+b.check.id+'"'):'')+'</div></div>').join('')+'</section><section class="info-card report-checks"><h2>Previous shifts</h2>'+(state!.shifts||[]).slice(1).map((v:Data)=>'<div class="data-row"><span>'+safe(day(v.shift.opened))+' · '+clock(v.shift.opened)+'</span><strong>'+safe(v.count)+' checks</strong><span>'+money(v.gross)+'</span><span>Cash variance '+money(v.variance)+'</span></div>').join('')+'</section>'
}
function settings() {
  const branch=state!.branch
  const forItem=(id:string)=>'data-id="'+safe(id)+'"'
  const devices=JSON.parse(branch.devices).map((d:Data,i:number)=>({...d,id:d.id||'legacy-'+i}))
  const stations=state!.stations
  const tableRows=state!.tables.map((t:Data)=>'<div class="module-row"><div><strong>Table '+safe(t.label)+'</strong><small>'+safe(t.zone)+(t.active?'':' · Archived')+'</small></div><div class="module-actions">'+
    (t.active?button('Table QR','showQR','secondary','qr',forItem(t.id))+button('Replace QR','tableRotate','secondary',undefined,forItem(t.id)):'')+
    button('Edit','tableEdit','secondary',undefined,forItem(t.id))+button(t.active?'Archive':'Restore','tableArchive','secondary',undefined,forItem(t.id))+'</div></div>').join('')
  return heading('RESTAURANT OPERATIONS','Branch settings','Manage tables, guest access, stations and pilot devices.')+
  '<div class="settings-grid"><section class="info-card"><div class="tile-top"><h2>Tables and QR codes</h2>'+button('Add table','tableAdd','secondary','plus')+'</div>'+tableRows+'</section><div class="column">'+
  '<section class="info-card"><h2>Guest access</h2><p>Require a four-digit code from the server before guests can join a table.</p>'+button(branch.require_code?'Disable table codes':'Require table codes','requireCode','secondary')+'</section>'+
  '<section class="info-card"><h2>Ordering and payments</h2><div class="module-actions">'+button('Order channels','channelConfig','secondary')+button('Payment methods','paymentConfig','secondary')+'</div></section>'+
  '<section class="info-card"><div class="tile-top"><h2>Kitchen stations</h2>'+button('Add station','stationAdd','secondary','plus')+'</div>'+stations.map((i:Data)=>'<div class="module-row"><strong>'+safe(i.name)+(i.active?'':' · Archived')+'</strong><div class="module-actions">'+button('Edit','stationEdit','secondary',undefined,forItem(i.id))+button(i.active?'Archive':'Restore','stationArchive','secondary',undefined,forItem(i.id))+'</div></div>').join('')+'</section>'+
  '<section class="info-card"><div class="tile-top"><h2>Devices</h2>'+button('Add device','device','secondary','plus')+'</div>'+devices.map((d:Data)=>'<div class="module-row"><div><strong>'+safe(d.name)+'</strong><small>'+safe(d.kind)+'</small></div><div class="module-actions">'+button('Edit','deviceEdit','secondary',undefined,forItem(d.id))+button('Remove','deviceRemove','secondary',undefined,forItem(d.id))+'</div></div>').join('')+'<p>Use the browser’s configured printer for receipts and tickets.</p></section>'+
  '<section class="info-card"><div class="tile-top"><h2>Tax profiles</h2>'+button('Add profile','tax','secondary','plus')+'</div>'+state!.taxProfiles.map((p:Data)=>'<div class="data-row"><span>'+safe(p.label)+' <small>'+safe(p.service)+' · '+safe(p.effective)+'</small></span><strong>'+p.rate/100+'%</strong>'+
    (p.effective>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi'}).format(Date.now())?button('Remove','taxRemove','secondary',undefined,forItem(p.id)):'')+'</div>').join('')+'</section></div></div>'
}

function methodName(value:string) {return ({cash:'Cash',terminal:'Bank terminal',demo:'Demo digital'} as Data)[value]||value}
function renderGuest() {
  const header='<header class="guest-header"><a class="guest-logo" href="'+safe(location.pathname)+'"><img src="/icon.png" alt=""><strong>QR Table</strong></a>'+button(language?'English':'اردو','language','secondary')+'</header>'
  if(!guest) {root.innerHTML='<div class="guest-wrap">'+header+'<div class="guest-hero"><h1>'+safe(forceOffline?tr('ask'):'Table unavailable')+'</h1></div></div>';return}
  const b=guest.bill
  const intro='<div class="guest-hero"><span class="eyebrow guest-eyebrow">'+safe(guest.branch.name)+' · '+safe(language?'میز':'TABLE')+' '+safe(guest.table.label)+'</span><h1>'+safe(guest.branch.organization)+'<span>.</span></h1><p>'+safe(tr('starter'))+'</p></div>'
  const menu=guest.menu.filter((m:Data)=>category==='All items'||m.category===category)
  const categories=['All items',...new Set<string>(guest.menu.map((m:Data)=>m.category))]
  const categoryNames:Data={'All items':'تمام اشیاء',Mains:'اہم پکوان',Sides:'ساتھ کے پکوان',Drinks:'مشروبات',Desserts:'میٹھے'}
  let content=''
  if(!guest.joined) {
    content='<div class="guest-join"><h2>'+safe(tr('join'))+'</h2>'+(guest.active?'<form data-form="join">'+(guest.branch.requireCode?'<label>'+safe(tr('code'))+'<input name="code" inputmode="numeric" maxlength="4" required></label>':'')+'<button class="btn primary block">'+safe(tr('join'))+'</button></form>':'<p>'+safe(tr('unavailable'))+'</p>')+'</div>'
  } else if(guestTab==='bill') {
    content='<div class="guest-bill"><h2>'+safe(tr('bill'))+'</h2>'+(b.lines.filter((l:Data)=>!l.voided).map((l:Data)=>'<div class="data-row"><span>'+l.quantity+'× '+safe(language?guest.menu.find((m:Data)=>m.id===l.item_id)?.ur||l.label:l.label)+'</span><strong>'+money(l.unit*l.quantity)+'</strong></div>').join('')||'<p>'+safe(tr('empty'))+'</p>')+
    '<div class="data-row"><span>'+safe(language?'ٹیکس':'Tax')+'</span><span>'+money(b.tax)+'</span></div>'+(b.discount?'<div class="data-row"><span>'+safe(language?'رعایت':'Discount')+'</span><span>−'+money(b.discount)+'</span></div>':'')+'<div class="data-row"><strong>'+safe(tr('total'))+'</strong><strong>'+money(b.total)+'</strong></div><div class="data-row"><span>'+safe(tr('balance'))+'</span><strong>'+money(b.balance)+'</strong></div><p>'+safe(tr('pay'))+'</p>'+
    (b.held?'<p>'+safe(language?'ادائیگی زیر تصدیق ہے۔':'A demo payment is pending.')+'</p>':'')+(guest.demo&&b.balance>b.held?button(language?'ڈیمو ادائیگی':'Try demo payment','pay','primary block','cash'):'')+(b.paid?button(language?'رسید':'Payment receipt','guestReceipt','secondary block','receipt'):'')+'</div>'
  } else {
    content='<div class="guest-cats chips">'+categories.map(c=>button(language?categoryNames[c]||c:c,'category',c===category?'primary':'secondary',undefined,'data-id="'+safe(c)+'"')).join('')+'</div><div class="guest-menu">'+menu.map((m:Data)=>'<article class="guest-item"><div><h2>'+safe(language?(m.ur||m.en):m.en)+'</h2>'+(language?'':'<p>'+safe(m.description)+'</p>')+'<strong>'+money(m.price)+'</strong></div><button class="round-add" data-action="addItem" data-id="'+safe(m.id)+'" aria-label="'+safe((language?'شامل کریں ':'Add ')+(language?m.ur:m.en))+'" '+(m.available?'':'disabled')+'>'+(m.available?icon('plus',22):safe(tr('sold')))+'</button></article>').join('')+'</div>'
  }
  root.innerHTML='<div class="guest-wrap">'+header+intro+(forceOffline?'<p class="offline-banner">'+safe(tr('ask'))+'</p>':'')+(guest.joined?'<div class="guest-tabs tabs"><button data-action="guestTab" data-id="menu" class="'+(guestTab==='menu'?'active':'')+'">'+safe(tr('menu'))+'</button><button data-action="guestTab" data-id="bill" class="'+(guestTab==='bill'?'active':'')+'">'+safe(tr('bill'))+'</button></div>':'')+content+(cart.length?'<div class="guest-sticky">'+button(tr('cart')+' ('+cart.reduce((sum,x)=>sum+x.quantity,0)+')','cart','primary block','bag')+'</div>':'')+'</div>'
}
function dialog(title:string, body:string, type='', submit?:typeof modalForm, wide=false) {
  modalType=type
  modalForm=submit??(()=>{})
  modal.className=wide?'wide':''
  modal.innerHTML='<div class="dialog-head"><h2>'+safe(title)+'</h2><button type="button" class="icon-button" aria-label="'+safe(guestToken?tr('close'):'Close')+'" data-action="modalClose">'+icon('close',21)+'</button></div><div class="dialog-body">'+body+'</div>'
  if(!modal.open) modal.showModal()
}
const field = (name:string,title:string,options='required',type='text') => '<label>'+safe(title)+'<input name="'+name+'" type="'+type+'" '+options+'></label>'
const select = (name:string,title:string,items:[string,string][]) => '<label>'+safe(title)+'<select name="'+name+'">'+items.map(([id,text])=>'<option value="'+safe(id)+'">'+safe(text)+'</option>').join('')+'</select></label>'
const inputMoney = (form:FormData, name='amount') => Math.round(Number(form.get(name))*100)
const boxForm = (body:string, cta:string) => '<form data-form="dialog">'+body+'<button class="btn primary block">'+safe(cta)+'</button></form>'
async function actionReload(data:Data,message?:string) {
  const result=await submitAction(data)
  modal.close()
  if(message) announce(result.queued?'Order saved locally. Kitchen will receive it after reconnecting.':message)
  await refresh()
  return result
}
function openPicker(tableId?:string) {
  const available=state!.tables.filter((t:Data)=>t.active!==0&&!state!.checks.some((b:Data)=>b.check.table_id===t.id))
  if(!available.length){announce('All tables are open.',true);return}
  dialog('Open a table',boxForm(tableId?'':select('table','Table',available.map((t:Data)=>[t.id,'Table '+t.label+' · '+t.zone])),'Open table').replace('<button',field('covers','Guests','required min="1" max="40" value="2"','number')+'<button'),'open',async(form)=>{
    selected=tableId||String(form.get('table'))
    takeaway=null
    await actionReload({action:'open',tableId:selected,covers:Number(form.get('covers'))},'Table opened.')
  })
}
function orderMenu() {
  const menu=(state!.menu||[]).filter((m:Data)=>m.available&&m.published)
  dialog('Add items','<div class="pick-menu">'+menu.map((m:Data)=>'<button data-action="addItem" data-id="'+safe(m.id)+'" class="pick-item"><strong>'+safe(m.en)+'</strong><span>'+money(m.price)+'</span>'+icon('plus',16)+'</button>').join('')+'</div>'+cartBody(),'order',sendOrder,true)
}
function cartBody() {
  return '<div class="cart-body">'+(cart.map((l,i)=>'<div class="data-row"><span>'+l.quantity+'× '+safe(l.label)+'</span><span>'+money(l.unit*l.quantity)+'</span><button aria-label="Remove item" class="icon-button" data-action="cartRemove" data-id="'+i+'">'+icon('close',15)+'</button></div>').join('')||'<p>'+safe(guestToken?tr('empty'):'Choose items to send to the kitchen.')+'</p>')+'</div>'+(cart.length?boxForm('',guestToken?tr('order'):'Send to kitchen'):'')
}
function addItem(item:Data) {
  const fields=item.modifiers.map((g:Data)=>select('mod_'+g.id,language&&guestMode()?g.ur:g.en,[
    ['',language&&guestMode()?(g.required?'انتخاب کریں':'کوئی نہیں'):(g.required?'Choose an option':'None')],
    ...g.options.map((o:Data)=>[o.id,(language&&guestMode()?o.ur:o.en)+(o.delta?' +'+money(o.delta):'')])
  ])).join('')
  dialog(language&&guestMode()?item.ur:item.en,boxForm(fields+field('quantity',language&&guestMode()?'تعداد':'Quantity','value="1" min="1" max="24" required','number')+field('note',language&&guestMode()?'نوٹ':'Kitchen note','maxlength="200"'),'Add to order'),'item',form=>{
    const modifiers:Record<string,string>={}
    let unit=item.price
    for(const group of item.modifiers) {
      const option=group.options.find((o:Data)=>o.id===form.get('mod_'+group.id))
      if(!option&&group.required)throw Error('Choose an option for '+(language&&guestMode()?group.ur:group.en)+'.')
      if(option) {modifiers[group.id]=option.id;unit+=option.delta}
    }
    cart.push({id:item.id,label:language&&guestMode()?item.ur:item.en,unit,quantity:Number(form.get('quantity')),modifiers,note:String(form.get('note')??'')})
    if(guestMode()) {modal.close();render();announce(language?'شامل کر دیا گیا':'Added to your order.')}
    else orderMenu()
  })
}
async function sendOrder() {
  const check=activeBill()
  if(!guestToken&&!check) throw Error('Select an open check.')
  const result=await submitAction({action:'order',...(guestToken?{}:{checkId:check.check.id}),items:cart.map(({id,quantity,modifiers,note})=>({id,quantity,modifiers,note}))})
  cart=[]
  modal.close()
  announce(result.queued?'Order queued. It will sync after reconnecting.':guestToken?tr('placed'):'Order sent to the kitchen.')
  await refresh()
}
function payDialog() {
  const b=guestToken?guest?.bill:activeBill()
  if(!b) return
  dialog(guestToken?'Demo digital checkout':'Take payment','<div class="payment-amount"><span>Available balance</span><strong>'+money(b.balance-b.held)+'</strong></div>'+boxForm((guestToken?'<p>Sandbox simulation. No money moves.</p>':select('method','Payment method',([['cash','Cash'],['terminal','Confirmed bank terminal']] as [string,string][]).filter(([key])=>JSON.parse(state!.branch.payment_methods).includes(key)))+field('reference','Terminal reference (if applicable)','maxlength="80"'))+field('tip','Optional tip (PKR)','value="0" min="0" step=".01"','number')+
  select('mode','Payment amount',[['full','Full available balance'],['custom','Custom amount'],['equal','Equal share'],['items','Selected items']])+
  '<div class="split-fields" data-split="custom" hidden>'+field('amount','Amount (PKR)','min="0.01" step="0.01"','number')+'</div>'+
  '<div class="split-fields" data-split="equal" hidden>'+field('parts','Split into','value="2" min="2" max="20"','number')+field('share','Share number','value="1" min="1" max="20"','number')+'</div>'+
  '<div class="split-fields" data-split="items" hidden>'+b.lines.filter((l:Data)=>!l.voided).map((l:Data)=>'<label class="check-input"><input type="checkbox" name="items" value="'+safe(l.id)+'">'+l.quantity+'× '+safe(l.label)+'</label>').join('')+'</div>',guestToken?'Reserve demo payment':'Record payment'),'pay',async(form)=>{
    const data={action:guestToken?'reserve':'payment',...(guestToken?{}:{checkId:b.check.id,method:form.get('method'),reference:form.get('reference')}),version:b.check.version,mode:form.get('mode'),amount:inputMoney(form),tip:inputMoney(form,'tip'),parts:Number(form.get('parts')),share:Number(form.get('share')),items:form.getAll('items')}
    if(!guestToken) {await actionReload(data,'Payment recorded.');return}
    const result=await submitAction(data)
    paymentId=result.paymentId
    guestTab='bill'
    await refresh()
    demoDialog(result.amount)
  })
}
function demoDialog(amount:number) {
  dialog('Demo payment','<div class="payment-amount"><span>Reserved amount</span><strong>'+money(amount)+'</strong></div><p>Simulate the provider confirming or declining this payment. No funds move.</p><div class="dialog-buttons">'+button('Simulate decline','demoFail','secondary')+button('Simulate confirmation','demoConfirm','primary')+'</div>','demo')
}
function receipt(b:Data, guestCopy=false) {
  const name=guestCopy?guest?.branch.organization:state?.branch.organization
  const branch=guestCopy?guest?.branch.name:state?.branch.name
  const title=guestCopy?'Payment receipt':'Check receipt'
  dialog(title,'<div class="print-sheet receipt-view"><h2>'+safe(name)+'</h2><p>'+safe(branch)+'</p><h3>'+title+'</h3><p>'+safe(guestCopy?'Table '+guest?.table.label:labelFor(b)?'Table '+labelFor(b):'Takeaway')+' · '+safe(b.check.id.slice(0,8))+'</p>'+
  b.lines.filter((l:Data)=>!l.voided).map((l:Data)=>'<div class="data-row"><span>'+l.quantity+'× '+safe(l.label)+'</span><b>'+money(l.unit*l.quantity)+'</b></div>').join('')+
  '<div class="data-row"><span>Tax</span><b>'+money(b.tax)+'</b></div>'+(b.discount?'<div class="data-row"><span>Discount</span><b>'+money(b.discount)+'</b></div>':'')+
  '<div class="data-row"><strong>Bill total</strong><b>'+money(b.total)+'</b></div>'+
  b.payments.filter((p:Data)=>p.status==='confirmed').map((p:Data)=>'<div class="data-row"><span>'+safe(methodName(p.method))+(p.tip?' · includes '+money(p.tip)+' tip':'')+'</span><b>'+money(p.amount+(p.tip||0))+'</b></div>').join('')+
  (b.refunded?'<div class="data-row"><span>Refunds</span><b>'+money(b.refunded)+'</b></div>':'')+'<div class="data-row"><strong>Balance due</strong><b>'+money(b.balance)+'</b></div><small>Payment record. Fiscal integration is in demo mode.</small></div>'+button('Print receipt','print','primary block','print'),'receipt')
}
function showQR(t:Data, qrOrigin=location.origin) {
  const image='/api/qr/'+encodeURIComponent(t.id)+'?origin='+encodeURIComponent(qrOrigin)
  const link=qrOrigin+'/g/'+t.qr
  dialog('Table '+t.label+' QR','<div class="print-sheet qr-sheet"><h2>'+safe(state!.branch.organization)+'</h2><p>Table '+safe(t.label)+' · '+safe(t.zone)+'</p><img width="510" height="510" src="'+safe(image)+'" alt="Ordering QR for table '+safe(t.label)+'"><strong>Scan to view the menu</strong><small>'+safe(link)+'</small></div><div class="dialog-buttons"><a class="btn secondary" href="'+safe(link)+'" target="_blank" rel="noopener">Open guest page</a><a class="btn secondary" href="'+safe(image)+'" download="qr-table-'+safe(t.label)+'.svg">Download QR</a>'+button('Print','print','primary','print')+'</div>'+boxForm(field('origin','Guest website origin','required value="'+safe(qrOrigin)+'"','url'),'Update QR'),'qr',form=>{
    const parsed=new URL(String(form.get('origin')))
    if(!['http:','https:'].includes(parsed.protocol)||parsed.username||parsed.password) throw Error('Use an HTTP or HTTPS website address.')
    showQR(t,parsed.origin)
  })
}
function optionsDialog() {
  const t=state!.tables.find((t:Data)=>t.id===selected)
  const b=activeBill()
  dialog('Check options',(t&&!takeaway?button('Table QR','showQR','secondary block','qr','data-id="'+safe(t.id)+'"'):'')+
  (state!.branch.require_code&&b&&!takeaway?'<p>Current guest code <strong>'+safe(b.check.code)+'</strong></p>':'')+
  (b&&t&&!takeaway?button('Move or merge table','move','secondary block','floor'):'')+
  (b&&isManager()?button('Apply discount','discount','secondary block')+button('Edit an item','amendChoose','secondary block')+button('Void an item','void','secondary block'):'')+
  (b&&b.paid?button('Payment receipt','receipt','secondary block','receipt','data-id="'+b.check.id+'"'):'')+
  (b&&canCash()&&!b.balance?button('Close check','closeCheck','primary block','check'):''),'options')
}
async function signIn(username:string,password:string) {
  await api('/api/session',{username,password})
  localStorage.removeItem('qr-signed-out')
  await refresh()
  listen()
}
function goto(next:string) {
  ;[page,subpage='']=next.replace(/^\//,'').split('/')
  if(page==='pos'&&subpage==='handheld')tab='checks'
  history.pushState({},'','/'+next.replace(/^\//,''))
  render()
  if(needsRefresh) {
    needsRefresh=false
    void refresh().catch(()=>{})
  }
}

const modules=mountModules({
  state:()=>state!,heading,safe,money,clock,day,button,field,select,boxForm,dialog,
  action:actionReload,submit:submitAction,api,goto,close:()=>modal.close(),refresh,
  resetBranch:()=>{cart=[];takeaway=null;selected='';filter='All tables';station='all';eventStream?.close();eventStream=null;listen()},
  announce
})

const commands:Record<string,(key:string)=>unknown> = {
  loginDemo:key=>signIn(key,'table24'),
  account:()=>dialog('Your workspace','<p>'+safe(state!.actor.name)+' · '+safe(state!.actor.role)+'</p>'+button('Sign out','logout','secondary block','logout')+
      button('Install or add to home screen','install','secondary block')+
      (useDemo?'<p>Switch demo role</p><div class="chips">'+roles.map(r=>button(r,'switchRole','secondary',undefined,'data-id="'+r+'"')).join('')+'</div>':''),'account'),
  logout:async()=>{await api('/api/logout',{});localStorage.setItem('qr-signed-out','1');localStorage.removeItem(cacheName);state=null;cart=[];eventStream?.close();eventStream=null;modal.close();render()},
  switchRole:async key=>{eventStream?.close();eventStream=null;modal.close();cart=[];await signIn(key,'table24')},
  workspace:()=>dialog('Restaurant workspace','<p><strong>'+safe(state!.branch.organization)+'</strong></p><p>'+safe(state!.branch.name)+'</p>'+
    (state!.actor.role==='owner'?(state!.workspace?.branches||[]).filter((i:Data)=>i.active&&i.id!==state!.branch.id)
      .map((i:Data)=>button('Switch to '+i.name,'switchBranch','secondary block',undefined,'data-id="'+safe(i.id)+'"')).join(''):''),'workspace'),
  install:async()=>{
    if(installPrompt) {
      modal.close()
      await installPrompt.prompt()
      installPrompt=null
      return
    }
    dialog('Add QR Table to your home screen','<p>On iPhone, open the Share menu in Safari and choose Add to Home Screen. On Android, use Install app or Add to Home screen in the browser menu.</p>','install')
  },
  channelCheck:key=>{goto('pos');commands.selectCheck(key)},
  handheld:()=>goto('pos/handheld'),
  goReports:()=>{if(canCash())goto('reports');else announce('Ask a cashier or manager to view shift details.')},
  floorTab:key=>{tab=key;render()},
  selectTable:key=>{selected=key;takeaway=null;cart=[];render();if(innerWidth<790)document.querySelector('.check-panel')?.scrollIntoView({block:'nearest'})},
  selectCheck:key=>{
    const b=state!.checks.find((row:Data)=>row.check.id===key)
    if(!b)return
    selected=b.check.table_id||selected
    takeaway=b.check.table_id?null:b.check.id
    cart=[];render()
  },
  openPicker:()=>openPicker(),
  openSelected:()=>openPicker(selected),
  takeaway:()=>dialog('New takeaway',boxForm(field('covers','Guests','min="1" max="40" value="1" required','number'),'Open takeaway'),'takeaway',async form=>{
    const result=await actionReload({action:'takeaway',covers:Number(form.get('covers'))},'Takeaway check opened.')
    takeaway=result.checkId;cart=[];render();orderMenu()
  }),
  checkOptions:optionsDialog,
  showQR:key=>{const t=state!.tables.find((t:Data)=>t.id===key); if(t)showQR(t)},
  move:()=>{
    const b=activeBill()
    dialog('Move or merge',boxForm(select('action','Action',[['move','Move to available table'],['merge','Merge into occupied table']])+
    select('tableId','Destination',state!.tables.filter((t:Data)=>t.id!==b.check.table_id).map((t:Data)=>[t.id,'Table '+t.label])),'Save'),'move',async f=>{
      const result=await actionReload({action:f.get('action'),checkId:b.check.id,tableId:f.get('tableId')},'Floor plan updated.')
      selected=result.tableId;render()
    })
  },
  discount:()=>{
    const b=activeBill()
    dialog('Apply discount',boxForm(field('amount','Discount (PKR)','min="0" step="0.01" required','number')+field('reason','Reason'),'Save discount'),'discount',
    f=>actionReload({action:'discount',checkId:b.check.id,amount:inputMoney(f),reason:f.get('reason')},'Discount saved.'))
  },
  void:()=>{
    const b=activeBill()
    dialog('Void an item',boxForm(select('line','Item',b.lines.filter((l:Data)=>!l.voided).map((l:Data)=>[l.id,l.quantity+'× '+l.label]))+field('reason','Reason'),'Void item'),'void',
    f=>actionReload({action:'void',checkId:b.check.id,lineId:f.get('line'),reason:f.get('reason')},'Item voided. The kitchen has the update.'))
  },
  amendChoose:()=>{
    const check=activeBill()
    const lines=check?.lines?.filter((row:Data)=>!row.voided)||[]
    if(!lines.length)return announce('This check has no items to edit.',true)
    dialog('Choose an item to edit',lines.map((l:Data)=>button(l.quantity+'× '+l.label,'amend','secondary block',undefined,'data-id="'+safe(l.id)+'"')).join(''),'amend')
  },
  amend:key=>{
    const b=activeBill()
    const line=b?.lines.find((row:Data)=>row.id===key&&!row.voided)
    const item=state?.menu.find((row:Data)=>row.id===line?.item_id&&row.published&&row.available)
    if(!line||!item)return announce('This item is unavailable. Void the original line to remove it.',true)
    const fields=item.modifiers.map((group:Data)=>{
      const selected=group.options.find((o:Data)=>line.modifiers.includes(o.en))
      const choices:[string,string][]=[['',group.required?'Choose an option':'None'],...group.options.map((o:Data)=>[o.id,o.en])]
      choices.sort(([a],[b])=>Number(b===(selected?.id??''))-Number(a===(selected?.id??'')))
      return select('mod_'+group.id,group.en,choices)
    }).join('')
    dialog('Edit '+item.en,boxForm(fields+field('quantity','Quantity','required min="1" max="24" value="'+line.quantity+'"','number')+
      field('note','Kitchen note','maxlength="200" value="'+safe(line.note)+'"')+field('reason','Reason for change'),'Send correction'),'amend',f=>
      actionReload({action:'amend',checkId:b.check.id,lineId:key,quantity:Number(f.get('quantity')),note:f.get('note'),reason:f.get('reason'),
        modifiers:Object.fromEntries(item.modifiers.map((g:Data)=>[g.id,f.get('mod_'+g.id)]))},'Kitchen received the correction.'))
  },
  order:()=>orderMenu(),
  addItem:key=>{const m=(publicRoute?publicState?.menu:guestToken?guest?.menu:state?.menu)?.find((x:Data)=>x.id===key&&x.available); if(m)addItem(m)},
  cart:()=>dialog(tr('cart'),cartBody(),'cart',sendOrder),
  cartRemove:key=>{cart.splice(Number(key),1);if(guestToken){render();dialog(tr('cart'),cartBody(),'cart',sendOrder)}else orderMenu()},
  pay:payDialog,
  closeCheck:async()=>{
    const b=activeBill()
    if(!b)return
    await actionReload({action:'close',checkId:b.check.id},'Check closed.')
    takeaway=null
    const closed=state?.closed?.find((r:Data)=>r.check.id===b.check.id)
    render()
    if(closed?.total)receipt(closed)
  },
  receipt:key=>{const b=[...state!.closed,...state!.checks].find((x:Data)=>x.check.id===key);if(b)receipt(b)},
  guestReceipt:()=>{if(guest?.bill)receipt(guest.bill,true)},
  ticketPrint:key=>{
    const t=state!.tickets.find((t:Data)=>t.id===key)
    if(!t)return
    dialog('Kitchen ticket','<div class="print-sheet"><h2>'+safe(t.station)+'</h2><p>'+safe(t.table_label?'Table '+t.table_label:'Takeaway')+' · '+clock(t.created)+'</p>'+t.items.map((l:Data)=>'<div class="data-row"><div>'+l.quantity+'× '+safe(l.label)+(l.voided?' (VOID)':'')+'<small>'+safe([...l.modifiers,l.note].filter(Boolean).join(' · '))+'</small></div></div>').join('')+'</div>'+button('Print ticket','print','primary block','print'),'ticket')
  },
  print:()=>window.print(),
  station:key=>{station=key;render()},
  ticketNext:key=>{
    const ticket=state!.tickets.find((t:Data)=>t.id===key)
    return actionReload({action:'ticket',ticketId:key,status:({waiting:'preparing',preparing:'ready',ready:'served'} as Data)[ticket.status]},'Kitchen ticket updated.')
  },
  shiftOpen:()=>dialog('Open shift',boxForm(field('amount','Opening cash (PKR)','min="0" step="0.01" value="0" required','number'),'Open shift'),'shift',
    f=>actionReload({action:'shiftOpen',amount:inputMoney(f)},'Shift opened.')),
  shiftClose:()=>dialog('Close shift','<p>Expected cash '+money(state!.shifts[0].expected)+'</p>'+boxForm(field('amount','Cash counted (PKR)','min="0" step="0.01" required','number'),'Close shift'),'shift',
    f=>actionReload({action:'shiftClose',amount:inputMoney(f)},'Shift closed.')),
  refund:key=>{
    const b=state!.closed.find((r:Data)=>r.check.id===key)
    if(!b)return
    dialog('Record refund',boxForm(select('payment','Original payment',b.payments.filter((p:Data)=>p.status==='confirmed').map((p:Data)=>[p.id,methodName(p.method)+' · '+money(p.amount)]))+
    field('amount','Refund amount (PKR)','min="0.01" step="0.01" required','number')+field('tip','Refunded tip (PKR)','value="0" min="0" step=".01"','number')+field('reason','Refund reason')+
    '<label class="check-input"><input type="checkbox" name="external"> For bank terminal, refund completed externally</label>','Record refund'),'refund',
    f=>actionReload({action:'refund',checkId:key,paymentId:f.get('payment'),amount:inputMoney(f),reason:f.get('reason'),tip:inputMoney(f,'tip'),externalConfirmed:f.has('external')},'Refund recorded.'))
  },
  menuAdd:()=>editMenu(),
  menuEdit:key=>editMenu(state!.menu.find((m:Data)=>m.id===key)),
  menuToggle:key=>{
    const item=state!.menu.find((m:Data)=>m.id===key)
    return actionReload({action:'menuToggle',itemId:key,available:!item.available},'Menu availability updated.')
  },
  tableAdd:()=>dialog('Add table',boxForm(field('name','Table label','maxlength="20" required')+field('zone','Floor area','value="Main floor" required')+field('seats','Seats','min="1" max="40" value="4" required','number'),'Add table'),'tableAdd',
    f=>actionReload({action:'tableAdd',name:f.get('name'),zone:f.get('zone'),seats:Number(f.get('seats'))},'Table added.')),
  stationAdd:()=>dialog('Add kitchen station',boxForm(field('name','Station name'),'Add station'),'stationAdd',f=>actionReload({action:'stationAdd',name:f.get('name')},'Station added.')),
  requireCode:()=>actionReload({action:'requireCode',enabled:!state!.branch.require_code},'Guest access updated.'),
  device:()=>dialog('Add device record',boxForm(field('name','Device name')+select('kind','Device type',[['POS tablet','POS tablet'],['Kitchen display','Kitchen display'],['Receipt printer','Receipt printer'],['Kitchen printer','Kitchen printer']]),'Add device'),'device',f=>actionReload({action:'device',name:f.get('name'),kind:f.get('kind')},'Device recorded.')),
  tax:()=>dialog('Add demo tax profile',boxForm(field('name','Profile label')+field('effective','Effective date','required','date')+
    select('service','Service type',[['all','All service types'],['dine-in','Dine-in'],['takeaway','Takeaway']])+field('rate','Tax rate (%)','min="0" max="100" step=".01" required','number'),'Save profile'),'tax',f=>actionReload({action:'tax',name:f.get('name'),effective:f.get('effective'),service:f.get('service'),rate:inputMoney(f,'rate')},'Tax profile saved.')),
  language:()=>{language=1-language;localStorage.setItem('qr-language',language?'ur':'en');render()},
  guestTab:key=>{guestTab=key;render()},
  category:key=>{category=key;render()},
  demoConfirm:()=>finishDemo('confirmed'),
  demoFail:()=>finishDemo('failed'),
  queue:()=>{
    const current=branchQueue()
    dialog('Order sync queue','<p>Queued orders stay on this device until they sync.</p>'+current.map(q=>'<div class="data-row"><div><strong>'+safe(q.status==='review'?'Needs review':'Waiting to sync')+'</strong><small>'+safe(q.error||clock(q.at))+'</small></div><span>'+q.data.items.length+' menu lines</span></div>').join('')+button('Retry connection','sync','primary block'),'queue')
  },
  sync:async()=>{await refresh();await syncQueue();commands.queue('')},
  modalClose:()=>modal.close(),
}

function editMenu(item?:Data) {
  const stations: [string,string][] = state!.stations.filter((s:Data)=>s.active!==0).map((s:Data)=>[s.id,s.name])
  if(item)stations.sort(([a],[b])=>Number(b===item.station_id)-Number(a===item.station_id))
  const groups:Data[]=[...(item?.modifiers??[])]
  while(groups.length<2)groups.push({options:[]})
  const optionsForm=groups.map((g,i)=>'<details class="option-edit" '+(g.en?'open':'')+'><summary>'+safe(g.en||'Add an option group')+'</summary>'+
    field('groupEn'+i,'Group name in English','value="'+safe(g.en??'')+'"')+field('groupUr'+i,'Group name in Urdu','dir="rtl" value="'+safe(g.ur??'')+'"')+
    '<label class="check-input"><input type="checkbox" name="required'+i+'" '+(g.required?'checked':'')+'> Guest must choose an option</label>'+
    Array.from({length:Math.max(g.options.length,3)},(_,j)=>'<div class="option-fields">'+field('optEn'+i+'_'+j,'Option in English','value="'+safe(g.options[j]?.en??'')+'"')+
      field('optUr'+i+'_'+j,'Option in Urdu','dir="rtl" value="'+safe(g.options[j]?.ur??'')+'"')+field('optPrice'+i+'_'+j,'Extra PKR','min="0" step=".01" value="'+safe((g.options[j]?.delta??0)/100)+'"','number')+'</div>').join('')+'</details>').join('')
  dialog(item?'Edit menu item':'Add menu item',boxForm(field('en','Name in English','required value="'+safe(item?.en||'')+'"')+
    field('ur','Name in Urdu','required dir="rtl" value="'+safe(item?.ur||'')+'"')+field('description','Description','maxlength="200" value="'+safe(item?.description||'')+'"')+
    field('category','Category','required value="'+safe(item?.category||'Mains')+'"')+select('station','Kitchen station',stations)+
    field('price','Price (PKR)','required min=".01" step=".01" value="'+safe(item?item.price/100:'')+'"','number')+
    optionsForm+'<label class="check-input"><input name="published" type="checkbox" '+(!item||item.published?'checked':'')+'> Published on menu</label>','Save menu item'),'menu',
    f=>{
      const modifiers=groups.map((g,i)=>({
        id:g.id,en:f.get('groupEn'+i),ur:f.get('groupUr'+i),required:f.has('required'+i),
        options:Array.from({length:Math.max(g.options.length,3)},(_,j)=>({id:g.options[j]?.id,en:f.get('optEn'+i+'_'+j),ur:f.get('optUr'+i+'_'+j),delta:inputMoney(f,'optPrice'+i+'_'+j)})).filter(o=>o.en||o.ur)
      })).filter(g=>g.en||g.ur||g.options.length)
      return actionReload({action:'menu',itemId:item?.id,en:f.get('en'),ur:f.get('ur'),description:f.get('description'),category:f.get('category'),station:f.get('station'),price:inputMoney(f,'price'),published:f.has('published'),modifiers},'Menu item saved.')
    },true)
}
async function finishDemo(outcome:string) {
  if(!paymentId)return
  await actionReload({action:'demoEvent',paymentId,outcome},outcome==='confirmed'?'Demo payment confirmed.': 'Demo payment declined. The reserved amount is available again.')
  paymentId=null
}
async function execute(operation:()=>unknown) {
  if(busy)return
  busy=true
  try {await operation()} catch(e) {
    announce(e instanceof TypeError?'Connection interrupted. Check your connection or ask staff.':(e as Error).message,true)
    if(e instanceof TypeError)toggleOnline(true)
    if(e instanceof HttpError && (e.status===409||e.status===410)) {
      if(modalType==='pay')modal.close()
      await refresh().catch(()=>{})
    }
  } finally {
    busy=false
    if(needsRefresh&&!modal.open) {
      needsRefresh=false
      void refresh().catch(()=>{})
    }
  }
}
document.addEventListener('click',event=>{
  const el=(event.target as HTMLElement).closest<HTMLElement>('[data-action],[data-page]')
  if(!el)return
  if(el.dataset.page) {
    if((event as MouseEvent).metaKey||(event as MouseEvent).ctrlKey)return
    event.preventDefault()
    goto(el.dataset.page)
    return
  }
  const command=commands[el.dataset.action||'']||modules.commands[el.dataset.action||'']||publicCommands[el.dataset.action||'']
  if(command) { event.preventDefault(); void execute(()=>command(el.dataset.id||'')) }
})
document.addEventListener('submit',event=>{
  const form=event.target as HTMLFormElement
  if(!form.dataset.form)return
  event.preventDefault()
  const data=new FormData(form)
  if(form.dataset.form==='login')void execute(()=>signIn(String(data.get('username')),String(data.get('password'))))
  if(form.dataset.form==='join')void execute(async()=>{await api(qr+'/join',{code:data.get('code')});cart=[];guestTab='menu';await refresh()})
  if(form.dataset.form==='dialog')void execute(()=>modalForm(data))
})
document.addEventListener('change',event=>{
  const el=event.target as HTMLSelectElement
  if(el.id==='zone'){filter=el.value;render()}
  if(el.name==='mode')modal.querySelectorAll<HTMLElement>('[data-split]').forEach(div=>div.hidden=div.dataset.split!==el.value)
})
window.addEventListener('popstate',()=>{page=location.pathname.split('/')[1]||'pos';subpage=location.pathname.split('/')[2]||'';render()})
window.addEventListener('online',()=>{void refresh().then(syncQueue)})
window.addEventListener('offline',()=>{toggleOnline(true);render()})
window.addEventListener('beforeinstallprompt',event=>{event.preventDefault();installPrompt=event as typeof installPrompt})
modal.addEventListener('close',()=>{
  if(needsRefresh&&!busy) {
    needsRefresh=false
    void refresh().catch(()=>{})
  }
})
async function init() {
  if(publicRoute) {await refreshPublic();window.setInterval(()=>{ if(publicRoute?.[1]==='order'&&!busy&&!modal.open&&document.visibilityState==='visible')void refreshPublic().catch(()=>{}) },8000);return}
  try {
    const health=await api('/api/health')
    useDemo=health.demo
    hostedDemo=Boolean(health.hosted)
  } catch {}
  await refresh(false)
  if(!guestToken&&!state&&useDemo&&!localStorage.getItem('qr-signed-out')&&['127.0.0.1','localhost','::1'].includes(location.hostname)) {
    await signIn('manager','table24')
  } else render()
  listen()
  if(!guestToken&&'serviceWorker' in navigator) void navigator.serviceWorker.register('/sw.js').catch(()=>{})
  timer=window.setInterval(async()=>{
    if(busy||modal.open||document.visibilityState!=='visible'||document.activeElement?.matches('input,select,textarea'))return
    await refresh(true).catch(()=>{})
    if(!guestToken) await syncQueue()
  },guestToken?7500:10000)
}
window.addEventListener('pagehide',()=>{clearInterval(timer);eventStream?.close()})


let publicState:Data|null=null
let publicError=''
let publicChannel='pickup'
let publicDemoPayment:string|null=null
const publicType=publicRoute?.[1]||''
const publicId=publicRoute?.[2]||''
const publicApi=publicRoute?'/api/'+(['shop','kiosk'].includes(publicType)?'shop':publicType)+'/'+encodeURIComponent(publicId):''
async function refreshPublic(){
  try {
    publicState=await api(publicApi)
    publicError=''
    if(publicType==='kiosk') publicChannel='kiosk'
    else if(publicState?.branch?.channels&&!publicState.branch.channels[publicChannel])publicChannel=publicState.branch.channels.pickup?'pickup':'delivery'
  } catch(e) {publicError=(e as Error).message}
  render()
}
async function publicWrite(path:string,data:Data) {
  const fingerprint=path+JSON.stringify(data)
  const key=ambiguous.get(fingerprint)||newKey()
  ambiguous.set(fingerprint,key)
  try {
    const result=await api(path,{...data,key})
    ambiguous.delete(fingerprint)
    return result
  } catch(e) {
    if(e instanceof HttpError&&e.status<500)ambiguous.delete(fingerprint)
    throw e
  }
}
function renderPublic(){
  const p=publicState
  const head='<header class="guest-header"><a href="'+safe(location.pathname)+'" class="guest-logo"><img src="/icon.png" alt=""><strong>QR Table</strong></a>'+
    (['shop','kiosk'].includes(publicType)?button(language?'English':'اردو','language','secondary'):'')+'</header>'
  if(!p||publicError){
    root.innerHTML='<div class="guest-wrap">'+head+'<div class="info-card"><h1>Service unavailable</h1><p>'+safe(publicError||'Loading…')+'</p>'+button('Retry','publicRefresh','primary')+'</div></div>';return
  }
  const isMenu=['shop','kiosk'].includes(publicType)
  const organization=isMenu?p.branch.organization:p.organization
  const intro='<div class="guest-hero"><span class="eyebrow guest-eyebrow">'+safe(isMenu?p.branch.name:p.branch)+'</span><h1>'+safe(organization)+'<span>.</span></h1><p>'+
    safe(publicType==='receipt'?'Shared payment receipt':publicType==='order'?'Order status':publicType==='kiosk'?(language?'کاؤنٹر آرڈر':'Counter order'):(language?'براہ راست آرڈر کریں':'Order from the restaurant'))+'</p></div>'
  let body=''
  if(isMenu) {
    const channels=p.branch.channels
    const eligible=publicType==='kiosk'?(channels.kiosk?['kiosk']:[]):['pickup','delivery'].filter(x=>channels[x])
    const controls='<div class="public-controls">'+eligible.map(ch=>button(({pickup:language?'پک اپ':'Pickup',delivery:language?'ڈیلیوری':'Delivery',kiosk:language?'کاؤنٹر':'Counter pickup'} as Data)[ch],'publicChannel',publicChannel===ch?'primary':'secondary',undefined,'data-id="'+ch+'"')).join('')+
      (publicType==='shop'&&p.branch.bookings?button(language?'میز بک کریں':'Request a reservation','publicBooking','secondary','clock'):'')+'</div>'
    const published=p.menu.filter((i:Data)=>i.published)
    const categories=['All items',...new Set<string>(published.map((i:Data)=>i.category))]
    const categoryLabels:Data={'All items':'تمام اشیاء',Mains:'اہم پکوان',Sides:'ساتھ کے پکوان',Drinks:'مشروبات',Desserts:'میٹھے'}
    const categoryButtons='<nav class="module-tabs" aria-label="Menu categories">'+categories.map(c=>
      button(language?categoryLabels[c]||c:c,'category',category===c?'primary':'secondary',undefined,'data-id="'+safe(c)+'"')).join('')+'</nav>'
    const items=published.filter((i:Data)=>category==='All items'||i.category===category)
    body=controls+(eligible.length?categoryButtons+'<div class="guest-menu">'+items.map((i:Data)=>'<article class="guest-item"><div><h2>'+safe(language?i.ur:i.en)+'</h2>'+
      (language?'':'<p>'+safe(i.description)+'</p>')+'<strong>'+money(i.price)+'</strong></div><button class="round-add" data-action="addItem" data-id="'+safe(i.id)+'" aria-label="'+safe('Add '+(language?i.ur:i.en))+'" '+(i.available?'':'disabled')+'>'+(i.available?icon('plus',22):safe(tr('sold')))+'</button></article>').join('')+
      '</div>':'<p class="module-empty">Ordering is unavailable right now.</p>')+
      (cart.length&&eligible.length?'<div class="guest-sticky">'+button(tr('cart')+' ('+cart.reduce((sum,l)=>sum+l.quantity,0)+')','publicCart','primary block','bag')+'</div>':'')
  } else {
    const bill=p.bill
    const label=publicType==='order'?'<span class="module-pill">'+safe(String(p.status).replaceAll('-',' '))+'</span>':''
    const paymentRows=bill.payments.filter((l:Data)=>l.status==='confirmed').map((l:Data)=>'<div class="data-row"><span>'+safe(methodName(l.method))+'</span><strong>'+money(l.amount+(l.tip||0))+'</strong></div>').join('')
    body='<section class="guest-bill"><div class="tile-top"><h2>'+safe(publicType==='receipt'?'Payment receipt':'Your order')+'</h2>'+label+'</div>'+
      bill.lines.filter((l:Data)=>!l.voided).map((l:Data)=>'<div class="data-row"><span>'+l.quantity+'× '+safe(l.label)+'</span><strong>'+money(l.unit*l.quantity)+'</strong></div>').join('')+
      (bill.serviceFee?'<div class="data-row"><span>Delivery</span><strong>'+money(bill.serviceFee)+'</strong></div>':'')+
      (bill.discount?'<div class="data-row"><span>Discount</span><strong>−'+money(bill.discount)+'</strong></div>':'')+
      '<div class="data-row"><span>Tax</span><strong>'+money(bill.tax)+'</strong></div><div class="data-row"><strong>Bill total</strong><strong>'+money(bill.total)+'</strong></div>'+
      paymentRows+(bill.refunded?'<div class="data-row"><span>Principal refunded</span><strong>'+money(bill.refunded)+'</strong></div>':'')+
      (publicType==='order'&&p.status!=='cancelled'?'<div class="data-row"><strong>Balance due</strong><strong>'+money(bill.balance)+'</strong></div>':'')+
      (publicType==='order'&&p.status!=='cancelled'&&bill.balance>bill.held&&p.demo?button('Try demo payment','publicPay','primary block','cash'):'')+
      (publicType==='receipt'||bill.paid?button('Print receipt','publicPrint','secondary block','print'):'')+'</section>'+
      (publicType==='order'&&p.branchId?'<div class="public-controls"><a class="btn secondary" href="'+(p.channel==='kiosk'?'/kiosk/':'/shop/')+safe(p.branchId)+'">'+(p.channel==='kiosk'?'Start next order':'Back to restaurant menu')+'</a></div>':'')
  }
  root.innerHTML='<div class="guest-wrap">'+head+intro+(p.demo&&publicType!=='receipt'?'<div class="hosted-banner">Shared demo. Enter sample information only.</div>':'')+body+'</div>'
}
function showPublicCart() {
  const address=publicChannel==='delivery'?field('address','Delivery address','required maxlength="180"'):''
  const customer=publicChannel==='kiosk'?'':field('customer','Name','required maxlength="65"')
  const contact=publicChannel==='kiosk'?'':field('contact','Phone'+(publicChannel==='delivery'?'':' (optional)'),publicChannel==='delivery'?'required':'','tel')
  const chosen=cart.map((r,i)=>'<div class="data-row"><strong>'+r.quantity+'× '+safe(r.label)+'</strong><span>'+money(r.unit*r.quantity)+'</span><button class="icon-button" aria-label="Remove item" data-action="publicRemove" data-id="'+i+'">'+icon('close',15)+'</button></div>').join('')
  const p=publicState!.branch
  const delivery=publicChannel==='delivery'?'<p>Delivery fee '+money(p.delivery_fee)+'. Tax is shown on the bill after ordering.</p>':''
  dialog('Review order',chosen+(cart.length?delivery+boxForm(customer+contact+address+(contact?'<label class="check-input"><input type="checkbox" name="consent"> Opt in to loyalty and offers</label>':''),'Place order'):'<p>Your order is empty.</p>'),
    'public',async f=>{
      const result=await publicWrite(publicApi+'/order',{channel:publicChannel,customer:f.get('customer'),contact:f.get('contact'),address:f.get('address'),
        consent:f.has('consent'),items:cart.map(({id,quantity,modifiers,note})=>({id,quantity,modifiers,note}))})
      location.assign('/order/'+encodeURIComponent(result.grant))
    })
}
const publicCommands:Record<string,(key:string)=>unknown>={
  publicRefresh:refreshPublic,
  publicChannel:key=>{publicChannel=key;render()},
  publicCart:showPublicCart,
  publicRemove:key=>{cart.splice(Number(key),1);render();showPublicCart()},
  publicBooking:()=>dialog('Request a reservation',boxForm(field('name','Guest name')+field('contact','Contact phone','required','tel')+
    field('covers','Party size','required min="1" max="40" value="2"','number')+field('slot','Date and time in Asia/Karachi','required','datetime-local')+
    field('note','Note (optional)','maxlength="180"'),'Request reservation'),'public',async f=>{
      await publicWrite(publicApi+'/booking',{kind:'reservation',name:f.get('name'),contact:f.get('contact'),covers:Number(f.get('covers')),
        slot:Date.parse(String(f.get('slot'))+'+05:00'),note:f.get('note')})
      dialog('Request received','<p>The restaurant will confirm your reservation using the contact number you provided.</p>','public')
    }),
  publicPay:()=>{
    const bill=publicState!.bill
    dialog('Demo payment','<p>No funds move during this simulation.</p>'+boxForm(field('amount','Amount (PKR)','required step=".01" min=".01" value="'+(bill.balance-bill.held)/100+'"','number')+
      field('tip','Optional tip (PKR)','step=".01" min="0" value="0"','number'),'Reserve demo payment'),'public',async f=>{
      const result=await publicWrite(publicApi+'/action',{action:'reserve',mode:'custom',version:bill.check.version,amount:inputMoney(f),tip:inputMoney(f,'tip')})
      publicDemoPayment=result.paymentId
      dialog('Simulate provider response','<p>Reserved '+money(result.amount)+'.</p><div class="dialog-buttons">'+button('Simulate decline','publicPayResult','secondary',undefined,'data-id="failed"')+
        button('Simulate confirmation','publicPayResult','primary',undefined,'data-id="confirmed"')+'</div>','public')
    })
  },
  publicPayResult:async key=>{
    await publicWrite(publicApi+'/action',{action:'demoEvent',paymentId:publicDemoPayment,outcome:key})
    publicDemoPayment=null
    modal.close()
    await refreshPublic()
    announce(key==='confirmed'?'Demo payment confirmed.':'Demo payment declined.')
  },
  publicPrint:()=>{
    const p=publicState!
    const copy=root.querySelector('.guest-bill')?.cloneNode(true) as HTMLElement|undefined
    if(!copy)return
    copy.querySelectorAll('button').forEach(button=>button.remove())
    dialog('Payment receipt','<div class="print-sheet receipt-view"><h2>'+safe(p.organization)+'</h2><p>'+safe(p.branch)+'</p>'+copy.innerHTML+
      '<small>Payment record. Fiscal integration is in demo mode.</small></div>'+button('Print receipt','print','primary block','print'),'public')
  }
}

void init().catch(e=>{announce((e as Error).message,true);render()})
