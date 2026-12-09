import type { DatabaseSync, SQLInputValue } from 'node:sqlite'
import { businessDate, ensure, id, now, transactional, token } from './store.ts'
import { randomInt } from 'node:crypto'
import { consumeRecipes } from './inventory.ts'

export type Row = Record<string, any>
export type Actor = { id: string; branch: string; role: string; name: string }
const moneyMax = 100_000_000
const quantity = (number: unknown, min = 1, max = 99) => {
  ensure(Number.isSafeInteger(number) && Number(number) >= min && Number(number) <= max, 'Enter an amount in the allowed range.', 400)
  return Number(number)
}
const label = (value: unknown, max = 80) => String(value ?? '').trim().slice(0, max)
export const all = (db: DatabaseSync, sql: string, ...params: SQLInputValue[]) => db.prepare(sql).all(...params) as Row[]
export const get = (db: DatabaseSync, sql: string, ...params: SQLInputValue[]) => db.prepare(sql).get(...params) as Row | undefined
export const run = (db: DatabaseSync, sql: string, ...params: SQLInputValue[]) => db.prepare(sql).run(...params)
export function audit(db: DatabaseSync, branch: string, actor: string, action: string, target: string, detail: unknown = null) {
  run(db,'INSERT INTO audit VALUES(?,?,?,?,?,?,?)',id(),branch,actor,action,target,JSON.stringify(detail),now())
}
const role = (actor: Actor, ...roles: string[]) => ensure(roles.includes(actor.role), 'Your role cannot perform this action.', 403)
const branchCheck = (db: DatabaseSync, branch: string, check: string) => {
  const result = get(db,'SELECT * FROM checks WHERE branch_id=? AND id=?',branch,check)
  ensure(result,'Check not found.',404)
  return result
}
const activeShift = (db: DatabaseSync, branch: string) => {
  const shift = get(db,'SELECT * FROM shifts WHERE branch_id=? AND closed IS NULL',branch)
  ensure(shift,'Open a shift before starting service.')
  return shift
}

export function menus(db: DatabaseSync, branch: string, allItems = false) {
  return all(db,'SELECT * FROM menu_items WHERE branch_id=? AND (published=1 OR ?=1) ORDER BY rowid',branch,Number(allItems))
    .map(item => ({...item, modifiers:JSON.parse(item.modifiers)}))
}

export function bill(db: DatabaseSync, check: Row) {
  const lines = all(db,`SELECT l.*,o.created,o.source FROM order_lines l JOIN orders o ON o.id=l.order_id
    WHERE o.check_id=? ORDER BY o.created,l.rowid`,check.id).map((item):Row => ({...item, modifiers: JSON.parse(item.modifiers)}))
  const payments = all(db,'SELECT * FROM payments WHERE check_id=? ORDER BY created',check.id)
    .map((p):Row => ({...p, items: JSON.parse(p.items)}))
  const refunds = all(db,'SELECT r.* FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE p.check_id=? ORDER BY r.created',check.id)
  const subtotal = lines.reduce((sum,line) => sum+(line.voided?0:line.quantity*line.unit),0)
  const discount = Math.min(check.discount,subtotal)
  const serviceFee=check.service_fee??0
  const tax = Math.floor(((subtotal-discount+serviceFee)*check.rate+5000)/10000)
  const total = subtotal-discount+serviceFee+tax
  const paid = payments.filter(p=>p.status==='confirmed').reduce((sum,p)=>sum+p.amount,0)
  const refunded = refunds.reduce((sum,r)=>sum+r.amount,0)
  const held = payments.filter(p=>p.status==='pending' && p.expires>now()).reduce((sum,p)=>sum+p.amount,0)
  const adjustedTotal = Math.max(0,total-refunded)
  return {check,lines,payments,refunds,subtotal,discount,tax,total,serviceFee,adjustedTotal,paid,refunded,held,balance:Math.max(0,adjustedTotal-(paid-refunded))}
}
export function guestBill(db: DatabaseSync, check: Row) {
  const result = bill(db,check)
  return {...result, check:{id:check.id,status:check.status,version:check.version}, lines:result.lines.map(({id,item_id,label,quantity,unit,voided,modifiers})=>({id,item_id,label,quantity,unit,voided,modifiers})), payments:result.payments.map(({amount,method,status,expires,tip})=>({amount,method,status,expires,tip})), refunds:result.refunds.map(({amount,created})=>({amount,created}))}
}
const editCheck = (db: DatabaseSync, check: Row) => run(db,'UPDATE checks SET version=version+1 WHERE id=?',check.id)
const locked = (db: DatabaseSync, check: Row) => ensure(!bill(db,check).payments.some(p=>p.status==='confirmed'||p.status==='pending'&&p.expires>now()),'This check has a confirmed or pending payment.')
const editable = (check: Row) => ensure(check.status==='open','This table session has ended.',410)

export function withRetry<T>(db: DatabaseSync, scope: string, key: unknown, request: unknown, operate:()=>T) {
  ensure(typeof key==='string' && /^[\w-]{12,120}$/.test(key),'A valid request key is required.',400)
  const body = JSON.stringify(request)
  return transactional(db,()=>{
    const previous = get(db,'SELECT * FROM retries WHERE scope=? AND key=?',scope,key)
    if (previous) {
      ensure(previous.request===body,'Request key was already used for another operation.')
      return JSON.parse(previous.result) as T
    }
    const answer = operate()
    run(db,'INSERT INTO retries VALUES(?,?,?,?)',scope,key,body,JSON.stringify(answer))
    return answer
  })
}

export function startCheck(db: DatabaseSync, branch: string, table: string | null, covers: unknown, channel?: string) {
  const shift = activeShift(db,branch)
  if (table) {
    ensure(get(db,'SELECT id FROM dining_tables WHERE id=? AND branch_id=? AND active=1',table,branch),'Table not found.',404)
    const existing = get(db,"SELECT id FROM checks WHERE table_id=? AND status='open'",table)
    if (existing) return {checkId:existing.id}
  }
  const kind = table?'dine-in':channel||'takeaway'
  const service = table?'dine-in':'takeaway'
  const rate = get(db,`SELECT rate FROM tax_profiles WHERE branch_id=? AND effective<=?
    AND service IN (?,'all') AND method='all' ORDER BY (service=?) DESC,effective DESC LIMIT 1`,branch,businessDate(),service,service)?.rate ?? 0
  const checkId = id()
  const code = String(randomInt(1000,10000))
  run(db,'INSERT INTO checks(id,branch_id,table_id,shift_id,kind,opened,covers,code,rate) VALUES(?,?,?,?,?,?,?,?,?)',checkId,branch,table,shift.id,kind,now(),quantity(covers,1,40),code,rate)
  return {checkId}
}

export function addOrder(db: DatabaseSync, check: Row, rows: unknown, source: string) {
  editable(check)
  ensure(!bill(db,check).payments.some(p=>p.status==='confirmed'||p.status==='pending'&&p.expires>now()),'Payment has begun. Ask staff to open a separate check.')
  ensure(Array.isArray(rows) && rows.length>0 && rows.length<=40,'Add at least one item.',400)
  const orderId = id()
  const time = now()
  run(db,'INSERT INTO orders VALUES(?,?,?,?,?)',orderId,check.id,check.branch_id,source,time)
  const stations = new Set<string>()
  for (const row of rows) {
    const item = get(db,'SELECT m.* FROM menu_items m JOIN stations s ON s.id=m.station_id WHERE m.id=? AND m.branch_id=? AND m.published=1 AND m.available=1 AND s.active=1',label(row?.id),check.branch_id)
    ensure(item,'A menu item is no longer available.')
    const modifiers: string[] = []
    let unit = Number(item.price)
    for (const group of JSON.parse(item.modifiers)) {
      const selected = group.options.find((o:Row)=>o.id===row.modifiers?.[group.id])
      ensure(!group.required||selected,'Choose an option for '+group.en+'.',400)
      if (selected) {
        modifiers.push(selected.en)
        unit += selected.delta
      }
    }
    const recipe=all(db,'SELECT ingredient_id,quantity FROM recipes WHERE menu_id=?',item.id)
    run(db,`INSERT INTO order_lines(id,order_id,station_id,item_id,label,quantity,unit,note,modifiers,recipe_snapshot)
      VALUES(?,?,?,?,?,?,?,?,?,?)`,id(),orderId,item.station_id,item.id,item.en,quantity(row.quantity,1,24),unit,label(row.note,200),JSON.stringify(modifiers),JSON.stringify(recipe))
    stations.add(item.station_id)
  }
  for (const station of stations) run(db,"INSERT INTO tickets VALUES(?,?,?,'waiting',?)",id(),orderId,station,time)
  editCheck(db,check)
  audit(db,check.branch_id,source,'order_added',orderId)
  return {orderId}
}

function payment(db: DatabaseSync, check: Row, data: Row, guestGrant?: string) {
  editable(check)
  ensure(data.version===check.version,'The bill changed. Review the current balance and try again.')
  expire(db,check.branch_id)
  const view = bill(db,check)
  const available = view.balance-view.held
  const method = guestGrant ? 'demo' : data.method
  ensure(['cash','terminal','demo'].includes(method),'Unsupported payment method.',400)
  const settings=get(db,'SELECT payment_methods FROM branches WHERE id=?',check.branch_id)!
  ensure(JSON.parse(settings.payment_methods).includes(method),'This payment method is disabled at the branch.')
  const tip=quantity(data.tip??0,0,moneyMax)
  const mode = data.mode ?? 'custom'
  let amount = data.amount
  let items: string[] = []
  let split: {base:number;parts:number;share:number}|null = null
  if (mode==='full') amount = available
  if (mode==='equal') {
    const peers = view.payments.filter(p=>p.split_parts && ['confirmed','pending'].includes(p.status))
    const parts = quantity(data.parts,2,20)
    ensure(!peers.length||peers[0].split_parts===parts,'Use the same group size as the first equal share.')
    const share = quantity(data.share ?? 1,1,parts)
    ensure(!peers.some(p=>p.split_share===share),'This share has already been paid or reserved.')
    const base = peers[0]?.split_base ?? available
    amount = Math.floor(base/parts)+(share<=base%parts?1:0)
    split = {base,parts,share}
  }
  if (mode==='items') {
    ensure(Array.isArray(data.items)&&data.items.length>0,'Choose the items to pay for.',400)
    items = [...new Set<string>(data.items)]
    const live = view.lines.filter(l=>!l.voided)
    const already = new Set(view.payments.filter(p=>['confirmed','pending'].includes(p.status)).flatMap(p=>p.items))
    ensure(items.every(key=>live.some(l=>l.id===key)&&!already.has(key)),'An item is already paid or reserved.')
    const apportioned = new Map<string,number>()
    let prefix = 0
    for (const line of live) {
      const previous = Math.floor(prefix*(view.total-view.serviceFee)/view.subtotal)
      prefix += line.unit*line.quantity
      apportioned.set(line.id,Math.floor(prefix*(view.total-view.serviceFee)/view.subtotal)-previous)
    }
    amount = items.reduce((sum,key)=>sum+apportioned.get(key)!,0)
  }
  ensure(['full','equal','items','custom'].includes(mode),'Unknown split mode.',400)
  amount = quantity(amount,1,moneyMax)
  ensure(amount<=available,'This amount exceeds the available balance.')
  const shift = activeShift(db,check.branch_id)
  const paymentId = id()
  const time = now()
  run(db,`INSERT INTO payments(id,check_id,shift_id,amount,method,status,expires,reference,created,confirmed,items,split_base,split_parts,split_share,initiated_by,tip)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,paymentId,check.id,shift.id,amount,method,method==='demo'?'pending':'confirmed',method==='demo'?time+180000:null,
    method==='terminal'?label(data.reference,80):null,time,method==='demo'?null:time,JSON.stringify(items),split?.base??null,split?.parts??null,split?.share??null,guestGrant??null,tip)
  if (method==='terminal') ensure(label(data.reference),'Enter the confirmed terminal reference.',400)
  audit(db,check.branch_id,guestGrant?'guest':'staff','payment_'+(method==='demo'?'reserved':'recorded'),paymentId,{method,amount})
  return {paymentId,amount,tip}
}

export function expire(db: DatabaseSync, branch: string) {
  run(db,`UPDATE payments SET status='expired' WHERE status='pending' AND method='demo' AND expires<=?
    AND check_id IN (SELECT id FROM checks WHERE branch_id=?)`,now(),branch)
}

function demoEvent(db: DatabaseSync, check: Row, data: Row, guestGrant: string) {
  expire(db,check.branch_id)
  const payment = get(db,"SELECT * FROM payments WHERE id=? AND check_id=? AND method='demo' AND initiated_by=?",label(data.paymentId),check.id,guestGrant)
  ensure(payment,'Demo payment not found.',404)
  const outcome = data.outcome
  ensure(outcome==='confirmed'||outcome==='failed','Invalid demo event.',400)
  const eventId = 'demo:'+payment.id
  const existing = get(db,'SELECT outcome FROM payment_events WHERE id=?',eventId)
  if (existing) {
    ensure(existing.outcome===outcome,'This demo event has already been finalized.')
    return {status:existing.outcome}
  }
  ensure(payment.status==='pending','This demo reservation is no longer pending.')
  run(db,'INSERT INTO payment_events VALUES(?,?,?,?)',eventId,payment.id,outcome,now())
  run(db,'UPDATE payments SET status=?,confirmed=? WHERE id=?',outcome,outcome==='confirmed'?now():null,payment.id)
  audit(db,check.branch_id,'demo-adapter','demo_'+outcome,payment.id)
  return {status:outcome}
}

export function guestAction(db: DatabaseSync, check: Row, data: Row, demo: boolean, guestGrant: string) {
  if (data.action==='order') return addOrder(db,check,data.items,'guest')
  ensure(demo,'Digital checkout is unavailable. Please pay at the counter.',403)
  if (data.action==='reserve') return payment(db,check,data,guestGrant)
  if (data.action==='demoEvent') return demoEvent(db,check,data,guestGrant)
  ensure(false,'Unknown guest action.',400)
}

export function ticketList(db: DatabaseSync, branch: string) {
  return all(db,`SELECT t.*,o.check_id,o.created,o.source,s.name station,d.label table_label
    FROM tickets t JOIN orders o ON o.id=t.order_id JOIN stations s ON s.id=t.station_id
    JOIN checks c ON c.id=o.check_id LEFT JOIN dining_tables d ON d.id=c.table_id
    WHERE o.branch_id=? AND c.status='open' ORDER BY o.created`,branch)
    .map(t=>({...t,items:all(db,`SELECT label,quantity,note,modifiers,voided FROM order_lines WHERE order_id=? AND station_id=? ORDER BY rowid`,t.order_id,t.station_id).map(l=>({...l,modifiers:JSON.parse(l.modifiers)}))}))
}

export function shiftReport(db: DatabaseSync, shift: Row) {
  const checks = all(db,"SELECT * FROM checks WHERE shift_id=? AND status='closed'",shift.id).map(c=>bill(db,c))
  const totals = all(db,"SELECT method,SUM(amount+tip) total,SUM(tip) tips FROM payments WHERE shift_id=? AND status='confirmed' GROUP BY method",shift.id)
  const refundTotals = all(db,'SELECT p.method,SUM(r.amount+r.tip_amount) total,SUM(r.tip_amount) tips FROM refunds r JOIN payments p ON p.id=r.payment_id WHERE r.shift_id=? GROUP BY p.method',shift.id)
  const tender = (method:string) => totals.find(p=>p.method===method)?.total??0
  const returned = (method:string) => refundTotals.find(p=>p.method===method)?.total??0
  const expected = shift.opening_cash + tender('cash')-returned('cash')
  const sum = (key:'total'|'subtotal'|'tax'|'discount') => checks.reduce((s,b)=>s+b[key],0)
  return {shift,count:checks.length,gross:sum('total'),subtotal:sum('subtotal'),tax:sum('tax'),discount:sum('discount'),
    tips:totals.reduce((s,r)=>s+r.tips,0)-refundTotals.reduce((s,r)=>s+r.tips,0),refunds:refundTotals.reduce((s,r)=>s+r.total,0),totals,refundTotals,expected,variance:shift.counted_cash==null?null:shift.counted_cash-expected}
}

export function staffAction(db: DatabaseSync, actor: Actor, data: Row, demo: boolean): Row {
  if(actor.role==='owner') actor={...actor,role:'manager'}
  const {branch} = actor
  const action = data.action
  const key = label(data.checkId)
  if (action==='ticket') {
    role(actor,'kitchen','manager','server')
    const ticket = get(db,'SELECT t.* FROM tickets t JOIN orders o ON o.id=t.order_id JOIN checks c ON c.id=o.check_id WHERE t.id=? AND o.branch_id=? AND c.status=?',label(data.ticketId),branch,'open')
    ensure(ticket,'Ticket not found.',404)
    const next = ({waiting:'preparing',preparing:'ready',ready:'served'} as Row)[ticket.status]
    ensure(next===data.status,'The ticket status has changed.')
    run(db,'UPDATE tickets SET status=?,updated=? WHERE id=?',next,now(),ticket.id)
    audit(db,branch,actor.id,'ticket_'+next,ticket.id)
    return {}
  }
  if (action==='open' || action==='takeaway') {
    role(actor,'manager','server','cashier')
    const result = startCheck(db,branch,action==='open'?label(data.tableId):null,data.covers??1)
    audit(db,branch,actor.id,action,result.checkId)
    return result
  }
  if (action==='shiftOpen' || action==='shiftClose') {
    role(actor,'manager','cashier')
    if (action==='shiftOpen') {
      ensure(!get(db,'SELECT id FROM shifts WHERE branch_id=? AND closed IS NULL',branch),'A shift is already open.')
      const shiftId = id()
      run(db,'INSERT INTO shifts(id,branch_id,opened,opening_cash) VALUES(?,?,?,?)',shiftId,branch,now(),quantity(data.amount,0,moneyMax))
      audit(db,branch,actor.id,action,shiftId)
      return {shiftId}
    }
    const shift = activeShift(db,branch)
    ensure(!get(db,"SELECT id FROM checks WHERE shift_id=? AND status='open'",shift.id),'Close all open checks before closing the shift.')
    run(db,'UPDATE shifts SET counted_cash=?,closed=?,closed_by=? WHERE id=?',quantity(data.amount,0,moneyMax),now(),actor.id,shift.id)
    audit(db,branch,actor.id,action,shift.id)
    return {shiftId:shift.id}
  }
  if (['menu','menuToggle','tableAdd','stationAdd','requireCode','tax','device'].includes(action)) {
    role(actor,'manager')
    if (action==='menuToggle') {
      const item = get(db,'SELECT id FROM menu_items WHERE id=? AND branch_id=?',label(data.itemId),branch)
      ensure(item,'Menu item not found.',404)
      run(db,'UPDATE menu_items SET available=? WHERE id=?',Number(Boolean(data.available)),item.id)
    }
    if (action==='menu') {
      const station = get(db,'SELECT id FROM stations WHERE id=? AND branch_id=? AND active=1',label(data.station),branch)
      ensure(station&&label(data.en)&&label(data.ur)&&label(data.category),'Add both menu names, category and a valid station.',400)
      const previous = data.itemId?get(db,'SELECT id FROM menu_items WHERE id=? AND branch_id=?',label(data.itemId),branch):null
      if (data.itemId) ensure(previous,'Menu item not found.',404)
      const values = [station.id,label(data.category),label(data.en),label(data.ur),label(data.description,200),quantity(data.price,1,moneyMax),Number(Boolean(data.published))]
      const groups = data.modifiers ?? []
      ensure(Array.isArray(groups)&&groups.length<=6,'Use up to six option groups per item.',400)
      const modifiers = groups.map((group,groupIndex)=>{
        ensure(label(group.en)&&label(group.ur)&&Array.isArray(group.options)&&group.options.length>0&&group.options.length<=12,'Each group needs both names and at least one option.',400)
        return {id:label(group.id)||'option-group-'+groupIndex,en:label(group.en),ur:label(group.ur),required:Boolean(group.required),
          options:group.options.map((option:Row,optionIndex:number)=>{
            ensure(label(option.en)&&label(option.ur),'Enter both names for each option.',400)
            return {id:label(option.id)||'option-'+optionIndex,en:label(option.en),ur:label(option.ur),delta:quantity(option.delta,0,moneyMax)}
          })}
      })
      if (previous) run(db,'UPDATE menu_items SET station_id=?,category=?,en=?,ur=?,description=?,price=?,published=?,modifiers=? WHERE id=?',...values,JSON.stringify(modifiers),previous.id)
      else run(db,'INSERT INTO menu_items(station_id,category,en,ur,description,price,published,modifiers,id,branch_id) VALUES(?,?,?,?,?,?,?,?,?,?)',...values,JSON.stringify(modifiers),id(),branch)
    }
    if (action==='tableAdd') {
      const name = label(data.name,20)
      ensure(name && !get(db,'SELECT id FROM dining_tables WHERE branch_id=? AND label=?',branch,name),'Enter a unique table label.',400)
      run(db,'INSERT INTO dining_tables(id,branch_id,label,zone,seats,qr) VALUES(?,?,?,?,?,?)',id(),branch,name,label(data.zone,40)||'Main floor',quantity(data.seats,1,40),token())
    }
    if (action==='stationAdd') {
      ensure(label(data.name),'Enter a station name.',400)
      run(db,'INSERT INTO stations(id,branch_id,name) VALUES(?,?,?)',id(),branch,label(data.name))
    }
    if (action==='requireCode') run(db,'UPDATE branches SET require_code=? WHERE id=?',Number(Boolean(data.enabled)),branch)
    if (action==='device') {
      ensure(label(data.name),'Enter a device name.',400)
      const record = get(db,'SELECT devices FROM branches WHERE id=?',branch)!
      const devices = JSON.parse(record.devices)
      devices.push({id:id(),name:label(data.name),kind:label(data.kind,40)})
      run(db,'UPDATE branches SET devices=? WHERE id=?',JSON.stringify(devices),branch)
    }
    if (action==='tax') {
      const effective=label(data.effective,10)
      const service=label(data.service)
      ensure(/^\d{4}-\d{2}-\d{2}$/.test(effective)&&['all','dine-in','takeaway'].includes(service),'Enter a date and service type.',400)
      run(db,`INSERT INTO tax_profiles VALUES(?,?,?,?,?,?) ON CONFLICT(branch_id,effective,service,method)
        DO UPDATE SET rate=excluded.rate,label=excluded.label`,id(),branch,label(data.name)||'Demo tax profile',effective,service,'all',quantity(data.rate,0,10000))
    }
    audit(db,branch,actor.id,action,branch)
    return {}
  }
  const check = branchCheck(db,branch,key)
  if (action==='refund') {
    role(actor,'manager')
    ensure(check.status==='closed','Close the check before issuing a refund.')
    const p = get(db,"SELECT * FROM payments WHERE id=? AND check_id=? AND status='confirmed'",label(data.paymentId),check.id)
    ensure(p,'Confirmed payment not found.',404)
    const amount = quantity(data.amount,1,moneyMax)
    const refunded = get(db,'SELECT COALESCE(SUM(amount),0) total,COALESCE(SUM(tip_amount),0) tips FROM refunds WHERE payment_id=?',p.id)!
    const tips=quantity(data.tip??0,0,moneyMax)
    ensure(amount<=p.amount-refunded.total&&tips<=p.tip-refunded.tips,'Refund exceeds the remaining refundable amount.')
    ensure(label(data.reason),'Enter a refund reason.',400)
    if (p.method==='terminal') ensure(data.externalConfirmed===true,'Confirm the refund on the original terminal first.')
    const refundId = id()
    run(db,'INSERT INTO refunds VALUES(?,?,?,?,?,?,?,?)',refundId,p.id,activeShift(db,branch).id,amount,label(data.reason,200),actor.id,now(),tips)
    const fiscal=get(db,'SELECT id FROM fiscal_documents WHERE check_id=?',check.id)
    if(fiscal)run(db,"INSERT INTO fiscal_adjustments VALUES(?,?,?,?,'preview')",id(),refundId,fiscal.id,now())
    audit(db,branch,actor.id,'refund',refundId,{amount,method:p.method})
    return {refundId}
  }
  editable(check)
  if (action==='order') {
    role(actor,'manager','server','cashier')
    return addOrder(db,check,data.items,'staff')
  }
  if (action==='payment') {
    role(actor,'manager','cashier')
    ensure(demo||data.method!=='demo','Demo payment is disabled.',403)
    return payment(db,check,data)
  }
  if (action==='close') {
    role(actor,'manager','cashier')
    const view = bill(db,check)
    ensure(!view.balance&&!view.held,'Settle the outstanding balance before closing.')
    run(db,"UPDATE checks SET status='closed',closed=?,version=version+1 WHERE id=?",now(),check.id)
    run(db,'DELETE FROM guest_sessions WHERE check_id=?',check.id)
    if (view.total>0) run(db,"INSERT INTO fiscal_documents VALUES(?,?,'demo','preview',?)",id(),check.id,now())
    consumeRecipes(db,branch,check.id,actor.id)
  } else if (action==='discount') {
    role(actor,'manager')
    locked(db,check)
    const amount=quantity(data.amount,0,moneyMax)
    ensure(amount<=bill(db,check).subtotal&&label(data.reason),'Enter a reason and a discount within the subtotal.',400)
    run(db,'UPDATE checks SET discount=?,version=version+1 WHERE id=?',amount,check.id)
  } else if (action==='void' || action==='amend') {
    role(actor,'manager')
    locked(db,check)
    ensure(label(data.reason),'Enter a reason for the change.',400)
    const line = get(db,'SELECT l.* FROM order_lines l JOIN orders o ON o.id=l.order_id WHERE l.id=? AND o.check_id=? AND voided IS NULL',label(data.lineId),check.id)
    ensure(line,'Order item not found.',404)
    run(db,'UPDATE order_lines SET voided=? WHERE id=?',now(),line.id)
    run(db,"UPDATE tickets SET status='waiting',updated=? WHERE order_id=? AND station_id=?",now(),line.order_id,line.station_id)
    if(action==='amend') addOrder(db,check,[{id:line.item_id,quantity:data.quantity,modifiers:data.modifiers,note:data.note}],'staff')
    else editCheck(db,check)
  } else if (action==='move' || action==='merge') {
    role(actor,'manager','server','cashier')
    ensure(check.kind==='dine-in','Select a dine-in check.')
    locked(db,check)
    const table=get(db,'SELECT id FROM dining_tables WHERE id=? AND branch_id=? AND active=1',label(data.tableId),branch)
    ensure(table&&table.id!==check.table_id,'Choose a different table.',400)
    const target=get(db,"SELECT * FROM checks WHERE table_id=? AND status='open'",table.id)
    if (action==='move') {
      ensure(!target,'That table is occupied. Use merge to combine checks.')
      run(db,'UPDATE checks SET table_id=?,version=version+1 WHERE id=?',table.id,check.id)
    } else {
      ensure(target&&target.shift_id===check.shift_id&&target.rate===check.rate,'Merge requires an occupied table with the same shift and tax profile.')
      locked(db,target)
      run(db,'UPDATE orders SET check_id=? WHERE check_id=?',target.id,check.id)
      run(db,'UPDATE checks SET covers=covers+?,discount=discount+?,version=version+1 WHERE id=?',check.covers,check.discount,target.id)
      run(db,"UPDATE checks SET status='merged',closed=? WHERE id=?",now(),check.id)
    }
    run(db,'DELETE FROM guest_sessions WHERE check_id=?',check.id)
    audit(db,branch,actor.id,action,check.id,table.id)
    return {checkId:target?.id??check.id,tableId:table.id}
  } else ensure(false,'Unknown staff action.',400)
  audit(db,branch,actor.id,action,check.id,{reason:label(data.reason,200)})
  return {checkId:check.id}
}
