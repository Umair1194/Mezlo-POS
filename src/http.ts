import type { IncomingMessage, ServerResponse } from 'node:http'
import type { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { stripTypeScriptTypes } from 'node:module'
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js'
import { ensure, hash, now, Problem, token, transactional, verifyPassword } from './store.ts'
import { addOrder, all, audit, bill, expire, get, guestAction, guestBill, menus, run, shiftReport, staffAction, startCheck, ticketList, withRetry, type Actor } from './operations.ts'
import { inventoryAction, inventoryData, inventoryRoles, text } from './inventory.ts'
import { accountingRows, bookData, bookingRoles, channelData, channelRoles, contactsData, createFulfillment, feature, financeRoles, importDemoMarketplace, managementAction, managementRoles, organizationData, platformData, publicBranch, reconciliationData, submitBooking } from './management.ts'

const clients = new Set<{branch:string;response:ServerResponse}>()
const attempts = new Map<string,{count:number;time:number}>()
const maxAge = 8*3600
const guestAge = 2*3600

function notify(branch:string) {
  for (const client of clients) if(client.branch===branch) client.response.write('event: change\ndata: {}\n\n')
}
function cookie(req:IncomingMessage,key:string) {
  return (req.headers.cookie??'').split(/;\s*/).find(x=>x.startsWith(key+'='))?.slice(key.length+1) ?? ''
}
function setCookie(res:ServerResponse,key:string,value:string,age:number,secure:boolean) {
  const item = `${key}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure?'; Secure':''}`
  res.appendHeader('Set-Cookie',item)
}
function reply(res:ServerResponse,value:unknown,status=200) {
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
  res.end(JSON.stringify(value))
}
async function payload(req:IncomingMessage) {
  ensure(req.headers['content-type']?.startsWith('application/json'),'Send a JSON request.',415)
  const chunks:Buffer[]=[]
  let size=0
  for await(const data of req) {
    size+=data.length
    ensure(size<=65536,'Request is too large.',413)
    chunks.push(data)
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    ensure(value&&typeof value==='object'&&!Array.isArray(value),'Enter a JSON object.',400)
    return value
  } catch { throw new Problem(400,'Invalid JSON request.') }
}
function throttle(key:string, limit:number) {
  const time=now()
  if(attempts.size>5000) for(const [entry,value] of attempts) if(time-value.time>60000) attempts.delete(entry)
  ensure(attempts.size<10000,'Too many requests. Try again shortly.',429)
  const entry=attempts.get(key)
  if (!entry||time-entry.time>=60000) attempts.set(key,{time,count:1})
  else { ensure(entry.count<limit,'Too many attempts. Try again in a minute.',429); entry.count++ }
}
function staff(db:DatabaseSync,req:IncomingMessage): Actor {
  const user = get(db,`SELECT u.id,u.name,s.branch_id branch,m.role FROM staff_sessions s JOIN users u ON u.id=s.user_id
    JOIN branch_access m ON m.user_id=u.id AND m.branch_id=s.branch_id
    JOIN branches b ON b.id=m.branch_id JOIN organizations o ON o.id=b.org_id
    WHERE s.token=? AND expires>? AND b.active=1 AND o.status='active'`,hash(cookie(req,'qr_staff')),now())
  ensure(user,'Sign in to continue.',401)
  return user as Actor
}
function branchInfo(db:DatabaseSync,branch:string) {
  return get(db,'SELECT b.*,o.name organization FROM branches b JOIN organizations o ON b.org_id=o.id WHERE b.id=?',branch)!
}
function activeTable(db:DatabaseSync,qr:string) {
  const table=get(db,`SELECT t.* FROM dining_tables t JOIN branches b ON b.id=t.branch_id JOIN organizations o ON o.id=b.org_id
    WHERE t.qr=? AND t.active=1 AND b.active=1 AND o.status='active'`,qr)
  ensure(table,'Table QR not found.',404)
  return {table,branch:branchInfo(db,table.branch_id),check:get(db,"SELECT * FROM checks WHERE table_id=? AND status='open'",table.id)}
}
function authorizedGuest(db:DatabaseSync,req:IncomingMessage, check:Record<string,any>|undefined) {
  return check&&get(db,'SELECT token FROM guest_sessions WHERE token=? AND check_id=? AND expires>?',hash(cookie(req,'qr_guest')),check.id,now())
}

function state(db:DatabaseSync,actor:Actor,demo:boolean,hosted:boolean) {
  const branch=branchInfo(db,actor.branch)
  if(actor.role==='platform') return {actor,branch:{id:branch.id,name:'Platform operations',organization:'Mezlo POS'},demo,hosted,platform:platformData(db,actor)}
  expire(db,actor.branch)
  const managers=managementRoles.includes(actor.role)
  const canRunFloor=['owner','manager','server','cashier'].includes(actor.role)
  const tickets=canRunFloor||actor.role==='kitchen'?ticketList(db,actor.branch):[]
  const stations=all(db,'SELECT * FROM stations WHERE branch_id=? AND (active=1 OR ?=1) ORDER BY rowid',actor.branch,Number(managers))
  const workspace=organizationData(db,actor)
  const base={actor,branch,stations,tickets,demo,hosted,workspace}
  if(actor.role==='kitchen') return base
  const checks=canRunFloor?all(db,"SELECT * FROM checks WHERE branch_id=? AND status='open' ORDER BY opened",actor.branch).map(c=>bill(db,c)):[]
  const tables=canRunFloor||bookingRoles.includes(actor.role)?all(db,'SELECT id,label,zone,seats,active,CASE WHEN ? THEN qr ELSE NULL END qr FROM dining_tables WHERE branch_id=? AND (active=1 OR ?=1) ORDER BY rowid',Number(canRunFloor),actor.branch,Number(managers)):[]
  const shifts=financeRoles.includes(actor.role)?all(db,'SELECT * FROM shifts WHERE branch_id=? ORDER BY opened DESC LIMIT 20',actor.branch).map(s=>shiftReport(db,s)):[]
  const closed=financeRoles.includes(actor.role)?all(db,`SELECT c.*, d.label table_label FROM checks c LEFT JOIN dining_tables d ON d.id=c.table_id WHERE c.branch_id=? AND c.status='closed' ORDER BY c.closed DESC LIMIT 30`,actor.branch).map(c=>bill(db,c)):[]
  const enabled=(value:string)=>workspace.org.features.includes(value)
  return {...base,checks,tables,menu:canRunFloor||['inventory','dispatcher'].includes(actor.role)?menus(db,actor.branch,managers||actor.role==='inventory'):[],shifts,closed,
    occupancy:all(db,"SELECT table_id FROM checks WHERE branch_id=? AND status='open' AND table_id IS NOT NULL",actor.branch).map(c=>c.table_id),
    inventory:enabled('inventory')&&inventoryRoles.includes(actor.role)?inventoryData(db,actor.branch):null,
    bookings:enabled('bookings')&&bookingRoles.includes(actor.role)?bookData(db,actor.branch):null,
    contacts:enabled('contacts')&&bookingRoles.includes(actor.role)?contactsData(db,actor.branch):null,
    channels:enabled('channels')&&channelRoles.includes(actor.role)?channelData(db,actor.branch):null,
    finance:enabled('reconciliation')&&financeRoles.includes(actor.role)?reconciliationData(db,actor.branch):null,
    fiscal:financeRoles.includes(actor.role)?all(db,'SELECT f.* FROM fiscal_documents f JOIN checks c ON c.id=f.check_id WHERE c.branch_id=? ORDER BY created DESC LIMIT 30',actor.branch):[],
    taxProfiles:managers?all(db,'SELECT * FROM tax_profiles WHERE branch_id=? ORDER BY effective DESC',actor.branch):[],
    audit:managers?all(db,'SELECT action,actor,target,created FROM audit WHERE branch_id=? ORDER BY created DESC LIMIT 30',actor.branch):[]}
}

function roleAction(db:DatabaseSync,actor:Actor,data:Record<string,any>,demo:boolean) {
  const action=text(data.action)
  if(action==='channelDemoImport')return importDemoMarketplace(db,actor,data,demo)
  if(action.startsWith('stock')) {
    ensure(feature(db,actor.branch,'inventory'),'Inventory is not enabled for this branch.',403)
    return inventoryAction(db,actor,data)
  }
  if(action==='platformDiagnostics') {
    ensure(actor.role==='platform','Platform access is required.',403)
    const grant=get(db,'SELECT * FROM support_grants WHERE id=? AND actor=? AND revoked IS NULL AND expires>?',text(data.id),actor.id,now())
    ensure(grant,'An active support session is required.',403)
    audit(db,grant.branch_id,actor.id,'support_diagnostics_read',grant.id)
    return {pendingPayments:get(db,`SELECT COUNT(*) count FROM payments p JOIN checks c ON c.id=p.check_id
      WHERE c.branch_id=? AND p.status='pending' AND p.expires>?`,grant.branch_id,now())!.count,
      settlementExceptions:get(db,"SELECT COUNT(*) count FROM settlements WHERE branch_id=? AND status='exception'",grant.branch_id)!.count,
      fiscalPreviews:get(db,`SELECT COUNT(*) count FROM fiscal_documents f JOIN checks c ON c.id=f.check_id
        WHERE c.branch_id=? AND f.status='preview'`,grant.branch_id)!.count}
  }
  if(/^(booking|contact|channel|settlement|receipt|platform|settings|team|paymentConfig|branch)/.test(action)) return managementAction(db,actor,data)
  return staffAction(db,actor,data,demo)
}

function qrSvg(value:string) {
  const qr=new QRCode(-1,1)
  qr.addData(value)
  qr.make()
  const size=qr.getModuleCount()
  const segments:string[]=[]
  for(let y=0;y<size;y++) for(let x=0;x<size;x++) if(qr.isDark(y,x)) segments.push(`M${x+4} ${y+4}h1v1h-1z`)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size+8} ${size+8}" shape-rendering="crispEdges"><path fill="white" d="M0 0h${size+8}v${size+8}H0z"/><path fill="#14151b" d="${segments.join('')}"/></svg>`
}

const asset = (path:string) => readFileSync(process.env.VERCEL ? resolve(process.cwd(),path.slice(3)) : new URL(path,import.meta.url))
const html=asset('../public/index.html')
const resources:Record<string,[string,string]> = {
  '/app.js':['application/javascript; charset=utf-8','../public/app.ts'],
  '/modules.js':['application/javascript; charset=utf-8','../public/modules.ts'],
  '/style.css':['text/css; charset=utf-8','../public/style.css'],
  '/manifest.webmanifest':['application/manifest+json','../public/manifest.webmanifest'],
  '/sw.js':['application/javascript; charset=utf-8','../public/sw.js'],
  '/icon.png':['image/png','../public/icon.png'],
  '/icon-192.png':['image/png','../public/icon-192.png'],
}
const staticFiles=new Map(Object.entries(resources).map(([url,[mime,file]])=>{
  const data=asset(file)
  return [url,{mime,data:file.endsWith('.ts')?Buffer.from(stripTypeScriptTypes(data.toString('utf8'))):data}]
}))

export async function handle(req:IncomingMessage,res:ServerResponse,db:DatabaseSync|null,options:{demo:boolean;hosted?:boolean;origin?:string;persist?:()=>Promise<void>}) {
  const {demo,hosted=false,origin,persist}=options
  const respond = async (response:unknown) => {
    if(req.method==='POST'&&persist) await persist()
    reply(res,response)
  }
  res.setHeader('X-Content-Type-Options','nosniff')
  res.setHeader('Referrer-Policy','no-referrer')
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'")
  try {
    const base=origin||(hosted?'https://':'http://')+req.headers.host
    const url=new URL(req.url??'/',base)
    const rewritten=hosted?url.searchParams.get('__route'):null
    const pathname=rewritten!==null?'/'+rewritten.replace(/^\/+/, ''):url.pathname
    const method=req.method
    const remote=(hosted?String(req.headers['x-forwarded-for']??'').split(',')[0]:req.socket.remoteAddress)||'local'
    if (method==='POST' && req.headers.origin) ensure(req.headers.origin===base,'This request came from another site.',403)
    if(pathname==='/api/health'&&method==='GET') return reply(res,{ok:!hosted||Boolean(db),demo,hosted},hosted&&!db?503:200)
    if(pathname.startsWith('/api/')) ensure(db,'Demo storage is not configured.',503)
    if(pathname==='/api/session'&&method==='POST') {
      throttle('staff:'+remote,20)
      const data=await payload(req)
      const username=String(data.username??'').slice(0,80)
      const user=get(db,`SELECT u.*,m.branch_id,m.role FROM users u JOIN branch_access m ON m.user_id=u.id
        JOIN branches b ON b.id=m.branch_id JOIN organizations o ON o.id=b.org_id
        WHERE username=? AND (?='' OR m.branch_id=?) AND b.active=1 AND o.status='active'
        ORDER BY (m.branch_id='gulberg') DESC,m.branch_id LIMIT 1`,username,String(data.branch??''),String(data.branch??''))
      ensure(user&&verifyPassword(String(data.password??'').slice(0,200),user.password),'Username or password is incorrect.',401)
      const session=token()
      transactional(db,()=>{
        run(db,'DELETE FROM staff_sessions WHERE token=? OR expires<=?',hash(cookie(req,'qr_staff')),now())
        run(db,'INSERT INTO staff_sessions VALUES(?,?,?,?)',hash(session),user.id,user.branch_id,now()+maxAge*1000)
      })
      setCookie(res,'qr_staff',session,maxAge,base.startsWith('https:'))
      return await respond({name:user.name,role:user.role,branch:user.branch_id})
    }
    if(pathname==='/api/logout'&&method==='POST') {
      run(db,'DELETE FROM staff_sessions WHERE token=?',hash(cookie(req,'qr_staff')))
      setCookie(res,'qr_staff','',0,base.startsWith('https:'))
      return await respond({ok:true})
    }
    if(pathname==='/api/state'&&method==='GET') return reply(res,state(db,staff(db,req),demo,hosted))
    if(pathname==='/api/branch'&&method==='POST') {
      const actor=staff(db,req)
      const data=await payload(req)
      const target=get(db,`SELECT b.id,b.org_id FROM branches b JOIN branches current ON current.org_id=b.org_id
        WHERE current.id=? AND b.id=? AND b.active=1`,actor.branch,text(data.branch))
      ensure(target&&actor.role==='owner','This branch is outside your access.',403)
      transactional(db,()=>{
        run(db,"INSERT INTO branch_access VALUES(?,?,'owner') ON CONFLICT(user_id,branch_id) DO NOTHING",actor.id,target.id)
        run(db,'UPDATE staff_sessions SET branch_id=? WHERE token=?',target.id,hash(cookie(req,'qr_staff')))
        audit(db,target.id,actor.id,'branch_switched',target.id)
      })
      return await respond({branch:target.id})
    }
    if(pathname==='/api/accounting.csv'&&method==='GET') {
      const rows=accountingRows(db,staff(db,req))
      const columns=['Check','Closed in Karachi','Channel','Subtotal PKR','Discount PKR','Tax PKR','Delivery PKR','Sales PKR','Cash PKR','Terminal PKR','Demo PKR','Tips PKR','Refund PKR','Refunded tips PKR']
      const csv=[columns,...rows].map(row=>row.map(value=>'"'+String(value??'').replaceAll('"','""')+'"').join(',')).join('\r\n')
      res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="mezlo-accounting.csv"','Cache-Control':'no-store'})
      return res.end(csv)
    }
    if(pathname==='/api/action'&&method==='POST') {
      const actor=staff(db,req)
      const data=await payload(req)
      const result=withRetry(db,'staff:'+actor.branch+':'+actor.id,data.key,data,()=>roleAction(db,actor,data,demo))
      notify(actor.branch)
      return await respond(result)
    }
    if(pathname==='/api/events'&&method==='GET') {
      if(hosted) return reply(res,{error:'Hosted demo uses polling.'},404)
      const actor=staff(db,req)
      ensure(clients.size<100,'Too many live displays.',503)
      res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-store','X-Accel-Buffering':'no'})
      res.write('event: ready\ndata: {}\n\n')
      const client={branch:actor.branch,response:res}
      clients.add(client)
      const ticker=setInterval(()=>{
        try { staff(db,req); res.write(': heartbeat\n\n') } catch { res.end() }
      },20000)
      res.on('close',()=>{clearInterval(ticker);clients.delete(client)})
      return
    }
    const qrRoute=pathname.match(/^\/api\/qr\/([\w-]+)$/)
    if(qrRoute&&method==='GET') {
      const actor=staff(db,req)
      ensure(['owner','manager','server','cashier'].includes(actor.role),'Floor access is required.',403)
      const table=get(db,'SELECT * FROM dining_tables WHERE id=? AND branch_id=? AND active=1',qrRoute[1],actor.branch)
      ensure(table,'Table not found.',404)
      const qrOrigin=url.searchParams.get('origin')||base
      const parsed=new URL(qrOrigin)
      ensure(['http:','https:'].includes(parsed.protocol)&&!parsed.username&&!parsed.password&&parsed.origin===qrOrigin&&qrOrigin.length<=180,'Enter a complete guest website origin.',400)
      res.writeHead(200,{'Content-Type':'image/svg+xml','Cache-Control':'no-store'})
      return res.end(qrSvg(parsed.origin+'/g/'+table.qr))
    }
    const shop=pathname.match(/^\/api\/shop\/([\w-]+)(?:\/(order|booking))?$/)
    if(shop) {
      const branch=publicBranch(db,shop[1])
      if(method==='GET'&&!shop[2])return reply(res,{branch,demo,menu:menus(db,branch.id)})
      if(method==='POST'&&shop[2]) {
        throttle('shop:'+remote,35)
        const data=await payload(req)
        const result=withRetry(db,'shop:'+branch.id,data.key,data,()=>{
          if(shop[2]==='booking')return submitBooking(db,branch.id,data,true)
          const channel=text(data.channel)
          ensure(branch.channels[channel]===true,'This order channel is unavailable at the branch.',403)
          const {checkId}=startCheck(db,branch.id,null,1,channel)
          if(channel==='delivery')run(db,'UPDATE checks SET service_fee=? WHERE id=?',branch.delivery_fee,checkId)
          const check=get(db,'SELECT * FROM checks WHERE id=?',checkId)!
          addOrder(db,check,data.items,channel)
          return {grant:createFulfillment(db,branch.id,checkId,data)}
        })
        notify(branch.id)
        return await respond(result)
      }
    }
    const order=pathname.match(/^\/api\/order\/([\w-]+)(?:\/(action))?$/)
    if(order) {
      const record=get(db,`SELECT f.*,b.name,b.payment_methods,o.name organization FROM fulfillment f JOIN branches b ON b.id=f.branch_id
        JOIN organizations o ON o.id=b.org_id WHERE f.grant=? AND b.active=1 AND o.status='active'`,order[1])
      ensure(record,'Order not found.',404)
      const check=get(db,'SELECT * FROM checks WHERE id=?',record.check_id)!
      if(method==='GET'&&!order[2]) {
        expire(db,record.branch_id)
        return reply(res,{organization:record.organization,branch:record.name,branchId:record.branch_id,status:record.status,channel:record.channel,
          demo:demo&&JSON.parse(record.payment_methods).includes('demo'),bill:guestBill(db,check)})
      }
      if(method==='POST'&&order[2]) {
        const data=await payload(req)
        ensure(['reserve','demoEvent'].includes(data.action),'This order cannot be changed.',400)
        const grant=hash('order:'+order[1])
        const output=withRetry(db,'channel:'+check.id,data.key,data,()=>guestAction(db,check,data,demo,grant))
        notify(record.branch_id)
        return await respond(output)
      }
    }
    const receipt=pathname.match(/^\/api\/receipt\/([\w-]+)$/)
    if(receipt&&method==='GET') {
      const row=get(db,`SELECT c.*,b.name branch,o.name organization,t.label table_label FROM receipt_links r JOIN checks c ON c.id=r.check_id
        JOIN branches b ON b.id=c.branch_id JOIN organizations o ON o.id=b.org_id
        LEFT JOIN dining_tables t ON t.id=c.table_id WHERE r.token=? AND r.revoked IS NULL AND c.status='closed'`,receipt[1])
      ensure(row,'That receipt link is unavailable.',404)
      return reply(res,{organization:row.organization,branch:row.branch,table:row.table_label,bill:guestBill(db,row)})
    }
    const guest=pathname.match(/^\/api\/guest\/([\w-]+)(?:\/(join|action))?$/)
    if(guest) {
      const [,qr,operation]=guest
      if(method==='GET' && !operation) {
        const {table,check,branch}=activeTable(db,qr)
        expire(db,branch.id)
        const joined=Boolean(authorizedGuest(db,req,check))
        return reply(res,{table:{label:table.label,zone:table.zone},branch:{name:branch.name,organization:branch.organization,requireCode:Boolean(branch.require_code)},
          active:Boolean(check),joined,demo:demo&&JSON.parse(branch.payment_methods).includes('demo'),menu:menus(db,branch.id),bill:joined?guestBill(db,check!):null})
      }
      if(method==='POST'&&operation==='join') {
        throttle('guest:'+remote,35)
        const data=await payload(req)
        const session=token()
        transactional(db,()=>{
          const {check,branch}=activeTable(db,qr)
          ensure(check,'Ask staff to open this table.')
          ensure(!branch.require_code||String(data.code)===check.code,'Enter the code provided by staff.',403)
          run(db,'DELETE FROM guest_sessions WHERE token=? OR expires<=?',hash(cookie(req,'qr_guest')),now())
          run(db,'INSERT INTO guest_sessions VALUES(?,?,?)',hash(session),check.id,now()+guestAge*1000)
        })
        setCookie(res,'qr_guest',session,guestAge,base.startsWith('https:'))
        return await respond({joined:true})
      }
      if(method==='POST'&&operation==='action') {
        throttle('orders:'+remote,90)
        const data=await payload(req)
        const {check,branch}=activeTable(db,qr)
        ensure(check&&authorizedGuest(db,req,check),'This table session has ended. Ask staff to rejoin.',403)
        const result=withRetry(db,'guest:'+check.id+':'+hash(cookie(req,'qr_guest')),data.key,data,()=>{
          const current=activeTable(db,qr).check
          ensure(current?.id===check.id&&authorizedGuest(db,req,current),'This table session has ended.',403)
          return guestAction(db,current!,data,demo,hash(cookie(req,'qr_guest')))
        })
        notify(branch.id)
        return await respond(result)
      }
    }
    const file=staticFiles.get(pathname)
    if(file&&method==='GET') {
      res.writeHead(200,{'Content-Type':file.mime,'Cache-Control':'no-cache'})
      return res.end(file.data)
    }
    if(method==='GET' && (pathname==='/'||/^\/(pos|kitchen|menu|reports|settings|admin|inventory|bookings|customers|channels|finance)(?:\/[\w-]+)?$/.test(pathname)||/^\/(g|shop|kiosk|order|receipt)\/[\w-]+$/.test(pathname))) {
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache'})
      return res.end(html)
    }
    reply(res,{error:'Page not found.'},404)
  } catch (error) {
    if(res.headersSent) return res.end()
    res.removeHeader('Set-Cookie')
    if(error instanceof Problem) return reply(res,{error:error.message},error.status)
    console.error(error)
    reply(res,{error:'QR Table could not complete this request.'},500)
  }
}
export function closeStreams() {
  for(const client of clients) client.response.end()
}
