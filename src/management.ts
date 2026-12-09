import type { DatabaseSync } from 'node:sqlite'
import { addOrder, audit, all, bill, get, run, startCheck, type Actor, type Row } from './operations.ts'
import { ensure, id, now, pin, token } from './store.ts'
import { integer, text } from './inventory.ts'

export const managementRoles=['owner','manager']
export const financeRoles=['owner','manager','finance','cashier']
export const bookingRoles=['owner','manager','host']
export const channelRoles=['owner','manager','cashier','dispatcher']
export const teamRoles=['owner','manager','cashier','server','kitchen','finance','host','inventory','dispatcher']
export const features=['inventory','bookings','contacts','channels','reconciliation']
export function feature(db:DatabaseSync,branch:string,key:string):boolean {
  const org=get(db,'SELECT o.features FROM organizations o JOIN branches b ON b.org_id=o.id WHERE b.id=?',branch)
  return Boolean(org&&JSON.parse(org.features).includes(key))
}
const needRole=(actor:Actor,roles:string[])=>ensure(roles.includes(actor.role),'Your role cannot perform this action.',403)
function branchRecord(db:DatabaseSync,branch:string,key:string) {
  const result=get(db,'SELECT target.* FROM branches target JOIN branches source ON source.org_id=target.org_id WHERE target.id=? AND source.id=?',key,branch)
  ensure(result,'Branch not found.',404)
  return result
}
function phone(value:unknown) {
  const result=text(value,32).replace(/[\s()-]/g,'')
  ensure(!result||/^\+?[\d]{8,15}$/.test(result),'Enter a valid phone number.',400)
  return result
}
function booking(db:DatabaseSync,branch:string,key:string) {
  const row=get(db,'SELECT * FROM bookings WHERE id=? AND branch_id=?',key,branch)
  ensure(row,'Booking not found.',404)
  return row
}
export function organizationData(db:DatabaseSync,actor:Actor){
  const org=get(db,'SELECT o.* FROM organizations o JOIN branches b ON b.org_id=o.id WHERE b.id=?',actor.branch)!
  const branches=actor.role==='owner'
    ? all(db,'SELECT id,name,city,active FROM branches WHERE org_id=? ORDER BY name',org.id)
    : all(db,'SELECT id,name,city,active FROM branches WHERE id=?',actor.branch)
  return {
    org:{name:org.name,plan:org.plan,features:JSON.parse(org.features)},
    branches,
    team:managementRoles.includes(actor.role)?all(db,`SELECT u.id,u.name,u.username,a.role FROM branch_access a JOIN users u ON u.id=a.user_id
      WHERE a.branch_id=? AND a.role<>'platform' ORDER BY u.name`,actor.branch):[]
  }
}
export function platformData(db:DatabaseSync,actor:Actor) {
  needRole(actor,['platform'])
  return {
    organizations:all(db,`SELECT o.*, (SELECT COUNT(*) FROM branches WHERE org_id=o.id AND active=1) branches
      FROM organizations o ORDER BY o.name`).map(o=>({...o,features:JSON.parse(o.features)})),
    branches:all(db,'SELECT id,org_id,name,city,active FROM branches ORDER BY org_id,name'),
    grants:all(db,`SELECT g.id,g.branch_id,g.reason,g.issued,g.expires,g.revoked,b.name FROM support_grants g JOIN branches b ON b.id=g.branch_id
      WHERE g.actor=? ORDER BY g.issued DESC LIMIT 40`,actor.id)
  }
}
export function bookData(db:DatabaseSync,branch:string){
  return all(db,`SELECT b.*,t.label table_label FROM bookings b LEFT JOIN dining_tables t ON t.id=b.table_id
    WHERE b.branch_id=? ORDER BY CASE WHEN b.status IN ('requested','confirmed','waiting') THEN 0 ELSE 1 END,b.slot DESC LIMIT 100`,branch)
}
export function contactsData(db:DatabaseSync,branch:string){
  return all(db,`SELECT c.*,COALESCE(SUM(l.points),0) points FROM contacts c LEFT JOIN loyalty_events l ON l.contact_id=c.id
    WHERE c.branch_id=? GROUP BY c.id ORDER BY c.archived,c.name LIMIT 100`,branch).map(c=>({...c,history:all(db,'SELECT points,reason,created FROM loyalty_events WHERE contact_id=? ORDER BY created DESC LIMIT 10',c.id)}))
}
export function channelData(db:DatabaseSync,branch:string) {
  return all(db,`SELECT f.id,f.check_id,f.channel,f.customer,f.contact,f.address,f.status,f.created,f.source,f.external_ref,c.status check_status
    FROM fulfillment f JOIN checks c ON c.id=f.check_id WHERE f.branch_id=? ORDER BY created DESC LIMIT 75`,branch)
}
export function reconciliationData(db:DatabaseSync,branch:string) {
  return {
    batches:all(db,`SELECT s.*,COUNT(sp.payment_id) payment_count FROM settlements s LEFT JOIN settlement_payments sp
      ON sp.settlement_id=s.id WHERE s.branch_id=? GROUP BY s.id ORDER BY s.settled_date DESC LIMIT 100`,branch),
    payments:all(db,`SELECT p.id,p.check_id,p.method,p.amount,p.tip,p.reference,p.status,p.created,
      COALESCE((SELECT SUM(r.amount+r.tip_amount) FROM refunds r WHERE r.payment_id=p.id),0) refunded
      FROM payments p JOIN checks c ON c.id=p.check_id LEFT JOIN settlement_payments sp ON sp.payment_id=p.id
      WHERE c.branch_id=? AND p.method IN ('terminal','demo') AND sp.payment_id IS NULL
      ORDER BY p.created DESC LIMIT 150`,branch),
    credits:all(db,`SELECT a.*,r.amount FROM fiscal_adjustments a JOIN refunds r ON r.id=a.refund_id JOIN payments p ON p.id=r.payment_id
      JOIN checks c ON c.id=p.check_id WHERE c.branch_id=? ORDER BY a.created DESC LIMIT 40`,branch)
  }
}

function createBranch(db:DatabaseSync,org:string,name:string,city:string) {
  ensure(name&&city,'Enter a branch name and city.',400)
  const key=id()
  run(db,"INSERT INTO branches(id,org_id,name,city,timezone) VALUES(?,?,?,?,'Asia/Karachi')",key,org,name,city)
  run(db,'INSERT INTO stations(id,branch_id,name) VALUES(?,?,?)',id(),key,'Hot kitchen')
  return key
}
export function submitBooking(db:DatabaseSync,branch:string,data:Row,publicRequest:boolean){
  ensure(feature(db,branch,'bookings'),'Bookings are unavailable at this branch.',403)
  const kind=text(data.kind)
  const name=text(data.name,70)
  ensure(['reservation','waitlist'].includes(kind)&&name,'Enter a guest name and booking type.',400)
  ensure(!publicRequest||kind==='reservation','Only reservations can be requested online.',403)
  const slot=kind==='waitlist'?now():integer(data.slot,1,now()+366*86400000,'Choose a valid reservation date.')
  if(publicRequest)ensure(slot>now(),'Choose a future reservation time.',400)
  const target=id()
  run(db,'INSERT INTO bookings(id,branch_id,kind,name,contact,covers,slot,status,note,created) VALUES(?,?,?,?,?,?,?,?,?,?)',
    target,branch,kind,name,phone(data.contact),integer(data.covers,1,40),slot,kind==='waitlist'?'waiting':publicRequest?'requested':'confirmed',text(data.note,180),now())
  return {id:target,status:kind==='waitlist'?'waiting':publicRequest?'requested':'confirmed'}
}
export function createFulfillment(db:DatabaseSync,branch:string,check:string,data:Row) {
  const channel=text(data.channel)
  ensure(['pickup','delivery','kiosk'].includes(channel),'Choose a supported order channel.',400)
  const branchRecord=get(db,'SELECT channels FROM branches WHERE id=?',branch)!
  ensure(feature(db,branch,'channels')&&JSON.parse(branchRecord.channels)[channel],'This ordering channel is currently disabled.',403)
  const address=text(data.address,180)
  const customer=text(data.customer,65)||(channel==='kiosk'?'Kiosk guest':'')
  const contact=phone(data.contact)
  ensure(customer&&(channel!=='delivery'||contact&&address),'Enter a name and delivery contact and address where required.',400)
  const grant=token()
  run(db,"INSERT INTO fulfillment(id,branch_id,check_id,grant,channel,customer,contact,address,status,created) VALUES(?,?,?,?,?,?,?,?,'received',?)",id(),branch,check,grant,channel,customer,contact,address,now())
  if(data.consent&&contact) {
    run(db,`INSERT INTO contacts(id,branch_id,name,phone,consent,consent_at,created)
      VALUES(?,?,?,?,1,?,?) ON CONFLICT(branch_id,phone) DO UPDATE SET name=excluded.name, consent=1, consent_at=excluded.consent_at, archived=0`,
      id(),branch,customer,contact,now(),now())
  }
  return grant
}
export function publicBranch(db:DatabaseSync,key:string):Row {
  const branch=get(db,`SELECT b.id,b.name,b.city,o.name organization,b.channels,b.delivery_fee FROM branches b
    JOIN organizations o ON o.id=b.org_id WHERE b.id=? AND b.active=1 AND o.status='active'`,key)
  ensure(branch,'This branch is unavailable.',404)
  return {...branch,channels:feature(db,key,'channels')?JSON.parse(branch.channels):{},bookings:feature(db,key,'bookings')}
}
export function importDemoMarketplace(db:DatabaseSync,actor:Actor,data:Row,demo:boolean) {
  needRole(actor,['owner','manager','dispatcher'])
  ensure(demo&&feature(db,actor.branch,'channels'),'The marketplace simulator is unavailable.',403)
  const reference=text(data.reference,80)
  ensure(reference&&text(data.customer,65)&&text(data.address,180),'Enter a sample order reference, guest and delivery address.',400)
  const prior=get(db,"SELECT id,check_id FROM fulfillment WHERE branch_id=? AND source='demo-marketplace' AND external_ref=?",actor.branch,reference)
  if(prior)return {id:prior.id,checkId:prior.check_id,reused:true}
  const {checkId}=startCheck(db,actor.branch,null,1,'delivery')
  const check=get(db,'SELECT * FROM checks WHERE id=?',checkId)!
  addOrder(db,check,data.items,'marketplace')
  const record=id()
  run(db,`INSERT INTO fulfillment(id,branch_id,check_id,grant,channel,customer,contact,address,status,created,source,external_ref)
    VALUES(?,?,?,?,'delivery',?,?,?,'received',?,'demo-marketplace',?)`,record,actor.branch,checkId,token(),text(data.customer,65),phone(data.contact),text(data.address,180),now(),reference)
  audit(db,actor.branch,actor.id,'demo_marketplace_order',record)
  return {id:record,checkId}
}
export function accountingRows(db:DatabaseSync,actor:Actor) {
  needRole(actor,financeRoles)
  const records=all(db,`SELECT c.id,c.closed,c.kind,c.service_fee FROM checks c WHERE branch_id=? AND status='closed' ORDER BY closed DESC LIMIT 500`,actor.branch)
  return records.map(row=>{
    const c=get(db,'SELECT * FROM checks WHERE id=?',row.id)!
    const b=bill(db,c)
    const sum=(method:string)=>b.payments.filter(p=>p.method===method&&p.status==='confirmed').reduce((a,p)=>a+p.amount,0)
    return [row.id,new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi',dateStyle:'short',timeStyle:'short'}).format(row.closed),
      row.kind,b.subtotal/100,b.discount/100,b.tax/100,row.service_fee/100,b.total/100,sum('cash')/100,sum('terminal')/100,sum('demo')/100,
      b.payments.reduce((a,p)=>a+(p.status==='confirmed'?p.tip:0),0)/100,b.refunded/100,b.refunds.reduce((a,r)=>a+r.tip_amount,0)/100]
  })
}
export function managementAction(db:DatabaseSync,actor:Actor,data:Row) {
  const {branch}=actor
  const action=data.action
  let target=text(data.id)
  if(action.startsWith('booking')) {
    needRole(actor,bookingRoles)
    ensure(feature(db,branch,'bookings'),'Bookings are disabled for this branch.',403)
    if(action==='bookingSave'&&!target) target=submitBooking(db,branch,data,false).id
    else {
      const b=booking(db,branch,target)
      if(action==='bookingSave') {
        ensure(['confirmed','waiting','requested'].includes(b.status),'Completed bookings cannot be edited.')
        ensure(text(data.name),'Enter a guest name.',400)
        run(db,'UPDATE bookings SET name=?,contact=?,covers=?,slot=?,note=? WHERE id=?',
          text(data.name,70),phone(data.contact),integer(data.covers,1,40),b.kind==='waitlist'?b.slot:integer(data.slot,1,now()+366*86400000),text(data.note,180),target)
      } else if(action==='bookingStatus') {
        const status=text(data.status)
        const next:Row={requested:['confirmed','cancelled'],confirmed:['seated','cancelled','no-show'],waiting:['seated','cancelled']}
        ensure(next[b.status]?.includes(status),'This booking has already been updated.')
        if(status==='seated') {
          const table=get(db,'SELECT id,seats FROM dining_tables WHERE id=? AND branch_id=? AND active=1',text(data.table),branch)
          ensure(table&&table.seats>=b.covers,'Choose an available table with enough seats.')
          ensure(!get(db,"SELECT id FROM checks WHERE table_id=? AND status='open'",table.id),'This table is already occupied.')
          const {checkId}=startCheck(db,branch,table.id,b.covers)
          run(db,'UPDATE bookings SET status=?,table_id=?,check_id=? WHERE id=?',status,table.id,checkId,target)
        } else run(db,'UPDATE bookings SET status=? WHERE id=?',status,target)
      } else ensure(false,'Unknown booking action.',400)
    }
  } else if(action.startsWith('contact')) {
    needRole(actor,bookingRoles)
    ensure(feature(db,branch,'contacts'),'Guest records are disabled for this branch.',403)
    if(action==='contactSave') {
      const name=text(data.name,70)
      const number=phone(data.phone)
      ensure(name&&number,'Enter a name and phone number.',400)
      ensure(!get(db,'SELECT id FROM contacts WHERE branch_id=? AND phone=? AND id<>?',branch,number,target),'This phone number already belongs to a contact.')
      if(target) {
        const previous=get(db,'SELECT * FROM contacts WHERE id=? AND branch_id=?',target,branch)
        ensure(previous,'Contact not found.',404)
        run(db,'UPDATE contacts SET name=?,phone=?,consent=?,consent_at=? WHERE id=?',name,number,data.consent?1:0,data.consent?(previous.consent_at||now()):null,target)
      } else {
        target=id()
        run(db,'INSERT INTO contacts(id,branch_id,name,phone,consent,consent_at,created) VALUES(?,?,?,?,?,?,?)',target,branch,name,number,data.consent?1:0,data.consent?now():null,now())
      }
    } else {
      const contact=get(db,'SELECT * FROM contacts WHERE id=? AND branch_id=?',target,branch)
      ensure(contact,'Contact not found.',404)
      if(action==='contactArchive')run(db,'UPDATE contacts SET archived=?,consent=0,consent_at=NULL WHERE id=?',contact.archived?0:1,target)
      else if(action==='contactLoyalty') {
        ensure(contact.consent&&!contact.archived,'The guest must opt in before recording loyalty points.')
        const delta=integer(data.points,-100000,100000)
        const balance=get(db,'SELECT COALESCE(SUM(points),0) total FROM loyalty_events WHERE contact_id=?',target)!.total
        ensure(delta&&balance+delta>=0&&text(data.reason),'Enter a reason and a points amount that keeps the balance at zero or above.',400)
        run(db,'INSERT INTO loyalty_events VALUES(?,?,?,?,?,?)',id(),target,delta,text(data.reason),actor.id,now())
      } else ensure(false,'Unknown contact action.',400)
    }
  } else if(action==='channelStatus') {
    needRole(actor,channelRoles)
    const order=get(db,'SELECT f.*,c.status check_status FROM fulfillment f JOIN checks c ON c.id=f.check_id WHERE f.id=? AND f.branch_id=?',target,branch)
    ensure(order,'Channel order not found.',404)
    const status=text(data.status)
    const next:Row={received:['accepted','cancelled'],accepted:['ready','cancelled'],ready:order.channel==='delivery'?['out-for-delivery','cancelled']:['completed','cancelled'],'out-for-delivery':['completed']}
    ensure(next[order.status]?.includes(status),'The order cannot move to this status.')
    if(status==='completed')ensure(order.check_status==='closed','Settle and close the check before completing fulfillment.')
    if(status==='cancelled') {
      ensure(order.check_status==='open'&&!get(db,"SELECT id FROM payments WHERE check_id=? AND (status='confirmed' OR status='pending' AND expires>?)",order.check_id,now()),'Void or refund the payment before cancelling.')
      run(db,"UPDATE checks SET status='cancelled',closed=?,version=version+1 WHERE id=?",now(),order.check_id)
    }
    run(db,'UPDATE fulfillment SET status=? WHERE id=?',status,target)
  } else if(action==='settlementSave'||action==='settlementStatus') {
    needRole(actor,['owner','manager','finance'])
    ensure(feature(db,branch,'reconciliation'),'Settlement management is disabled.',403)
    if(action==='settlementStatus') {
      const batch=get(db,'SELECT * FROM settlements WHERE id=? AND branch_id=?',target,branch)
      ensure(batch&&batch.status==='exception'&&text(data.note),'Add a note to resolve an open exception.')
      run(db,"UPDATE settlements SET status='reviewed',note=? WHERE id=?",text(data.note,240),target)
    } else {
      const method=text(data.method)
      const reference=text(data.reference)
      const date=text(data.date,10)
      ensure(['terminal','demo'].includes(method)&&reference&&/^\d{4}-\d{2}-\d{2}$/.test(date),'Enter a method, reference and settlement date.',400)
      ensure(!get(db,'SELECT id FROM settlements WHERE method=? AND reference=? AND branch_id=?',method,reference,branch),'A batch already uses that reference.')
      ensure(Array.isArray(data.payments)&&data.payments.length>0&&data.payments.length<=100,'Select payments to match.',400)
      const ids=[...new Set<string>(data.payments)]
      let total=0
      for(const key of ids){
        const p=get(db,`SELECT p.*, COALESCE((SELECT SUM(r.amount+r.tip_amount) FROM refunds r WHERE r.payment_id=p.id),0) refunded
          FROM payments p JOIN checks c ON c.id=p.check_id LEFT JOIN settlement_payments s ON s.payment_id=p.id
          WHERE p.id=? AND c.branch_id=? AND p.status='confirmed' AND p.method=? AND s.payment_id IS NULL`,key,branch,method)
        ensure(p,'Each payment must be confirmed, unmatched and use the batch’s method.')
        total+=p.amount+p.tip-p.refunded
      }
      const fee=integer(data.fee,0,total)
      const landed=integer(data.landed,0,100_000_000)
      const status=landed===total-fee?'matched':'exception'
      target=id()
      run(db,'INSERT INTO settlements VALUES(?,?,?,?,?,?,?,?,?,?)',target,branch,method,reference,total,fee,landed,date,status,text(data.note,240))
      for(const key of ids)run(db,'INSERT INTO settlement_payments VALUES(?,?)',target,key)
    }
  } else if(action==='receiptShare'||action==='receiptRevoke') {
    needRole(actor,financeRoles)
    const check=get(db,"SELECT id FROM checks WHERE id=? AND branch_id=? AND status='closed'",target,branch)
    ensure(check,'Closed check not found.',404)
    if(action==='receiptRevoke')run(db,'UPDATE receipt_links SET revoked=? WHERE check_id=? AND revoked IS NULL',now(),target)
    else {
      const recent=get(db,'SELECT token FROM receipt_links WHERE check_id=? AND revoked IS NULL',target)
      const link=recent?.token??token()
      if(!recent)run(db,'INSERT INTO receipt_links VALUES(?,?,?,NULL)',link,target,now())
      audit(db,branch,actor.id,action,target)
      return {path:'/receipt/'+link}
    }
  } else if(action.startsWith('platform')) {
    needRole(actor,['platform'])
    if(action==='platformSave') {
      const name=text(data.name)
      const plan=text(data.plan)
      ensure(name&&['pilot','core','pro'].includes(plan),'Enter an organization name and select a plan.',400)
      const enabled=Array.isArray(data.features)?data.features.filter((f:unknown)=>features.includes(String(f))):[]
      if(target) {
        ensure(get(db,'SELECT id FROM organizations WHERE id=?',target),'Organization not found.',404)
        run(db,'UPDATE organizations SET name=?,plan=?,features=? WHERE id=?',name,plan,JSON.stringify(enabled),target)
      } else {
        target=id()
        run(db,'INSERT INTO organizations(id,name,plan,features) VALUES(?,?,?,?)',target,name,plan,JSON.stringify(enabled))
        const branchId=createBranch(db,target,text(data.branchName),text(data.city))
        const initial=saveStaff(db,branchId,{name:data.ownerName,username:data.ownerUsername,password:data.ownerPassword,role:'owner'},true)
        audit(db,branchId,actor.id,'platform_onboarded',target,{owner:initial})
      }
    } else if(action==='platformSupport') {
      ensure(get(db,'SELECT id FROM branches WHERE id=?',target)&&text(data.reason),'Choose a branch and enter a support reason.',400)
      const key=id()
      run(db,'INSERT INTO support_grants VALUES(?,?,?,?,?,?,NULL)',key,target,actor.id,text(data.reason,180),now(),now()+30*60000)
      audit(db,target,actor.id,'support_granted',key)
      return {id:key}
    } else if(action==='platformRevoke') {
      const grant=get(db,'SELECT * FROM support_grants WHERE id=? AND actor=? AND revoked IS NULL',target,actor.id)
      ensure(grant,'Active support session not found.',404)
      run(db,'UPDATE support_grants SET revoked=? WHERE id=?',now(),target)
      audit(db,grant.branch_id,actor.id,action,target)
      return {id:target}
    } else ensure(false,'Unknown platform action.',400)
    audit(db,branch,actor.id,action,target)
    return {id:target}
  } else {
    needRole(actor,managementRoles)
    if(action==='branchSave'||action==='branchArchive') {
      needRole(actor,['owner'])
      const current=branchRecord(db,branch,branch)
      if(action==='branchArchive') {
        const record=branchRecord(db,branch,target)
        ensure(target!==branch,'Switch to another branch before archiving this one.')
        if(record.active)ensure(!get(db,"SELECT id FROM checks WHERE branch_id=? AND status='open'",target),'Close every open check before archiving.')
        run(db,'UPDATE branches SET active=? WHERE id=?',record.active?0:1,target)
      } else {
        const name=text(data.name)
        const city=text(data.city)
        ensure(name&&city,'Enter a branch name and city.',400)
        if(target) {
          branchRecord(db,branch,target)
          run(db,'UPDATE branches SET name=?,city=? WHERE id=?',name,city,target)
        } else {
          target=createBranch(db,current.org_id,name,city)
          run(db,"INSERT INTO branch_access VALUES(?,?,'owner')",actor.id,target)
        }
      }
    } else if(action==='teamSave'||action==='teamRemove') {
      if(target) {
        const member=get(db,'SELECT * FROM branch_access WHERE user_id=? AND branch_id=?',target,branch)
        ensure(member&&member.role!=='platform'&&target!==actor.id&&(actor.role==='owner'||member.role!=='owner'),'You cannot change this membership.',403)
      }
      if(action==='teamRemove') {
        ensure(target,'Select a member.',400)
        run(db,'DELETE FROM branch_access WHERE branch_id=? AND user_id=?',branch,target)
        run(db,'DELETE FROM staff_sessions WHERE branch_id=? AND user_id=?',branch,target)
      } else target=saveStaff(db,branch,data,actor.role==='owner')
    } else if(action==='channelConfig') {
      run(db,'UPDATE branches SET channels=?,delivery_fee=? WHERE id=?',
        JSON.stringify({pickup:Boolean(data.pickup),delivery:Boolean(data.delivery),kiosk:Boolean(data.kiosk)}),
        integer(data.fee,0,500_000),branch)
    } else if(action==='paymentConfig') {
      ensure(data.cash||data.terminal,'Enable cash or bank terminal for counter checkout.',400)
      const methods=['cash','terminal','demo'].filter(method=>Boolean(data[method]))
      run(db,'UPDATE branches SET payment_methods=? WHERE id=?',JSON.stringify(methods),branch)
    } else if(action==='settingsTable'||action==='settingsStation'||action==='settingsDevice'||action==='settingsTax') {
      target=entitySettings(db,branch,action,data)
    } else ensure(false,'Unknown management action.',400)
  }
  audit(db,branch,actor.id,action,target)
  return {id:target}
}
function saveStaff(db:DatabaseSync,branch:string,data:Row,owner:boolean) {
  const target=text(data.id)
  const role=text(data.role)
  ensure(teamRoles.includes(role)&&(owner||role!=='owner'),'Choose an allowed branch role.',400)
  if(target) {
    run(db,'UPDATE branch_access SET role=? WHERE branch_id=? AND user_id=?',role,branch,target)
    return target
  }
  const username=text(data.username,60).toLowerCase()
  const display=text(data.name,70)
  const password=String(data.password??'')
  ensure(/^[\w.-]{3,60}$/.test(username)&&display&&password.length>=12&&password.length<=128,'Enter a name, a valid username and a temporary password of 12–128 characters.',400)
  ensure(!get(db,'SELECT id FROM users WHERE username=?',username),'This username is already in use.')
  const key=id()
  run(db,'INSERT INTO users VALUES(?,?,?,?)',key,username,display,pin(password))
  run(db,'INSERT INTO branch_access VALUES(?,?,?)',key,branch,role)
  return key
}
function entitySettings(db:DatabaseSync,branch:string,action:string,data:Row) {
  const target=text(data.id)
  if(action==='settingsDevice') {
    const record=get(db,'SELECT devices FROM branches WHERE id=?',branch)!
    const devices=JSON.parse(record.devices).map((d:Row,i:number)=>({...d,id:d.id??'legacy-'+i}))
    ensure(devices.some((d:Row)=>d.id===target),'Device not found.',404)
    if(data.remove)run(db,'UPDATE branches SET devices=? WHERE id=?',JSON.stringify(devices.filter((d:Row)=>d.id!==target)),branch)
    else {
      ensure(text(data.name)&&text(data.kind),'Enter a device name and type.',400)
      run(db,'UPDATE branches SET devices=? WHERE id=?',JSON.stringify(devices.map((d:Row)=>d.id===target?{id:target,name:text(data.name),kind:text(data.kind)}:d)),branch)
    }
  } else if(action==='settingsTax') {
    const profile=get(db,'SELECT * FROM tax_profiles WHERE id=? AND branch_id=?',target,branch)
    ensure(profile,'Tax profile not found.',404)
    ensure(profile.effective>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi'}).format(now()),'Only future tax profiles can be removed. Add a new effective-dated profile to replace a current one.')
    run(db,'DELETE FROM tax_profiles WHERE id=?',target)
  } else if(action==='settingsStation') {
    const row=get(db,'SELECT * FROM stations WHERE id=? AND branch_id=?',target,branch)
    ensure(row,'Station not found.',404)
    if(data.archive) {
      if(row.active)ensure(!get(db,'SELECT id FROM menu_items WHERE station_id=? AND published=1 LIMIT 1',target),'Move or unpublish this station’s menu items first.')
      run(db,'UPDATE stations SET active=? WHERE id=?',row.active?0:1,target)
    } else {
      ensure(text(data.name),'Enter a station name.',400)
      run(db,'UPDATE stations SET name=? WHERE id=?',text(data.name),target)
    }
  } else {
    const table=get(db,'SELECT * FROM dining_tables WHERE id=? AND branch_id=?',target,branch)
    ensure(table,'Table not found.',404)
    if(data.rotate||data.archive) {
      ensure(!get(db,"SELECT id FROM checks WHERE table_id=? AND status='open'",target),'Close the table before changing or rotating its QR.')
      if(data.rotate)run(db,'UPDATE dining_tables SET qr=? WHERE id=?',token(),target)
      else run(db,'UPDATE dining_tables SET active=? WHERE id=?',table.active?0:1,target)
    } else {
      const name=text(data.name,20)
      ensure(name&&!get(db,'SELECT id FROM dining_tables WHERE label=? AND branch_id=? AND id<>?',name,branch,target),'Enter an unused table label.',400)
      run(db,'UPDATE dining_tables SET label=?,zone=?,seats=? WHERE id=?',name,text(data.zone,40)||'Main floor',integer(data.seats,1,40),target)
    }
  }
  return target
}
