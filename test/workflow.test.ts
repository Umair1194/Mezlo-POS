import assert from 'node:assert/strict'
import test from 'node:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { bill, get, guestAction, guestBill, run, shiftReport, staffAction, ticketList, withRetry } from '../src/operations.ts'
import { now, openDatabase, Problem } from '../src/store.ts'

const manager={id:'manager',name:'Ayesha Khan',role:'manager',branch:'gulberg'}
const server={id:'server',name:'Hassan Ali',role:'server',branch:'gulberg'}
function setup(t: Parameters<Parameters<typeof test>[1]>[0]) {
  const dir=mkdtempSync(join(tmpdir(),'qr-table-test-'))
  const file=join(dir,'branch.sqlite')
  let db=openDatabase(file,true)
  t.after(()=>{db.close();rmSync(dir,{recursive:true,force:true})})
  return {get db(){return db},restart(){db.close();db=openDatabase(file,true)}}
}

test('one check accepts both order channels and posts cash exactly once after a restart',t=>{
  const fixture=setup(t)
  const {db}=fixture
  const {checkId}=staffAction(db,manager,{action:'open',tableId:'t01',covers:2},true)
  const check=()=>get(fixture.db,'SELECT * FROM checks WHERE id=?',checkId)!
  const order={action:'order',items:[{id:'soda',quantity:1,modifiers:{ice:'none'}},{id:'naan',quantity:2}]}
  const guestKey=randomUUID()
  const result=withRetry(db,'guest:a',guestKey,order,()=>guestAction(db,check(),order,true,'a'))
  fixture.restart()
  const retry=withRetry(fixture.db,'guest:a',guestKey,order,()=>assert.fail('This order should not execute again'))
  assert.deepEqual(retry,result)

  const staffOrder={action:'order',checkId,items:[{id:'daal',quantity:1,note:'No garnish'}]}
  const staffKey=randomUUID()
  withRetry(fixture.db,'staff:gulberg:server',staffKey,staffOrder,()=>staffAction(fixture.db,server,staffOrder,true))
  fixture.restart()
  withRetry(fixture.db,'staff:gulberg:server',staffKey,staffOrder,()=>assert.fail('Queued staff order should not replay after restart'))
  const rows=ticketList(fixture.db,'gulberg').filter(ticket=>ticket.check_id===checkId)
  assert.equal(rows.length,3)
  assert.equal(rows.find(ticket=>ticket.station_id==='bar')?.items[0].modifiers[0],'No ice')
  assert.equal(rows.flatMap(ticket=>ticket.items).filter(line=>line.note==='No garnish').length,1)
  staffAction(fixture.db,manager,{action:'ticket',ticketId:rows[0].id,status:'preparing'},true)

  const cash={action:'payment',checkId,version:check().version,method:'cash',mode:'full'}
  const cashKey=randomUUID()
  withRetry(fixture.db,'cashier',cashKey,cash,()=>staffAction(fixture.db,manager,cash,true))
  withRetry(fixture.db,'cashier',cashKey,cash,()=>assert.fail('Cash must not post twice'))
  assert.equal(bill(fixture.db,check()).balance,0)
  run(fixture.db,'INSERT INTO guest_sessions VALUES(?,?,?)','guest-session',checkId,now()+60000)
  staffAction(fixture.db,manager,{action:'close',checkId},true)
  assert.equal(get(fixture.db,'SELECT token FROM guest_sessions WHERE check_id=?',checkId),undefined)
  const closedBill=bill(fixture.db,check())
  assert.equal(closedBill.payments.length,1)
  assert.equal(get(fixture.db,'SELECT adapter FROM fiscal_documents WHERE check_id=?',checkId)?.adapter,'demo')
  assert.throws(()=>staffAction(fixture.db,manager,{action:'close',checkId},true),Problem)
  const report=shiftReport(fixture.db,get(fixture.db,"SELECT * FROM shifts WHERE id='seed-shift'")!)
  assert.equal(report.gross,972000+closedBill.total)
  assert.equal(report.expected,1000000+648000+closedBill.total)

  staffAction(fixture.db,manager,{action:'refund',checkId,paymentId:closedBill.payments[0].id,amount:10000,reason:'Demo partial refund'},true)
  const refunded=bill(fixture.db,check())
  assert.equal(refunded.adjustedTotal,closedBill.total-10000)
  assert.equal(refunded.balance,0)
  assert.equal(shiftReport(fixture.db,report.shift).expected,report.expected-10000)
  assert.equal(shiftReport(fixture.db,report.shift).refunds,10000)

  const next=staffAction(fixture.db,manager,{action:'open',tableId:'t01',covers:1},true)
  assert.notEqual(next.checkId,checkId)
  assert.deepEqual(guestBill(fixture.db,get(fixture.db,'SELECT * FROM checks WHERE id=?',next.checkId)!).lines,[])
})

test('concurrent split reservations, decline, expiration and callback duplication preserve the balance',t=>{
  const {db}=setup(t)
  const raw=get(db,"SELECT * FROM checks WHERE id='sample-04'")!
  const reserve=(mode:string,guest:string,fields:Record<string,unknown>={})=>withRetry(db,'guest:'+guest,randomUUID(),fields,()=>guestAction(db,raw,{action:'reserve',version:raw.version,mode,...fields},true,guest))
  const event=(paymentId:string,outcome:string,guest:string)=>withRetry(db,'callback:'+guest,randomUUID(),{paymentId,outcome},()=>guestAction(db,raw,{action:'demoEvent',paymentId,outcome},true,guest))
  const first=reserve('equal','alice',{parts:3,share:1})
  const second=reserve('equal','bob',{parts:3,share:2})
  const third=reserve('equal','cara',{parts:3,share:3})
  assert.equal(first.amount+second.amount+third.amount,bill(db,raw).total)
  assert.throws(()=>reserve('equal','other',{parts:3,share:2}),/already been/)
  assert.throws(()=>event(first.paymentId,'confirmed','bob'),/not found/)
  event(first.paymentId,'confirmed','alice')
  event(first.paymentId,'confirmed','alice')
  assert.equal(get(db,'SELECT COUNT(*) count FROM payment_events')?.count,1)
  event(second.paymentId,'failed','bob')
  run(db,'UPDATE payments SET expires=? WHERE id=?',now()-1000,third.paymentId)
  assert.throws(()=>event(third.paymentId,'confirmed','cara'),/no longer pending/)
  const replacement=reserve('equal','dina',{parts:3,share:3})
  assert.equal(replacement.amount,third.amount)
  const available=bill(db,raw).balance-bill(db,raw).held
  assert.throws(()=>reserve('custom','extra',{amount:available+1}),/available balance/)
  assert.equal(reserve('full','staff-fallback').amount,available)
})

test('roles and branches cannot post outside their permissions',t=>{
  const {db}=setup(t)
  assert.throws(()=>staffAction(db,{...manager,branch:'juniper'}, {action:'close',checkId:'sample-04'},true),/Check not found/)
  assert.throws(()=>staffAction(db,server,{action:'payment',checkId:'sample-04',method:'cash'},true),/role/)
  assert.throws(()=>staffAction(db,server,{action:'menuToggle',itemId:'naan',available:false},true),/role/)
  const locked=get(db,"SELECT * FROM checks WHERE id='sample-04'")!
  assert.throws(()=>guestAction(db,locked,{action:'reserve'},false,'x'),/unavailable/)
})

test('shift close reconciles actual cash and rejects an open check',t=>{
  const {db}=setup(t)
  assert.throws(()=>staffAction(db,manager,{action:'shiftClose',amount:0},true),/Close all open checks/)
  for(const c of db.prepare("SELECT * FROM checks WHERE status='open' AND branch_id='gulberg'").all()){
    staffAction(db,manager,{action:'payment',checkId:c.id,version:c.version,method:'cash',mode:'full'},true)
    staffAction(db,manager,{action:'close',checkId:c.id},true)
  }
  const shift=get(db,"SELECT * FROM shifts WHERE id='seed-shift'")!
  const expected=shiftReport(db,shift).expected
  staffAction(db,manager,{action:'shiftClose',amount:expected-1000},true)
  assert.equal(shiftReport(db,get(db,"SELECT * FROM shifts WHERE id='seed-shift'")!).variance,-1000)
  staffAction(db,manager,{action:'shiftOpen',amount:600000},true)
  assert.ok(get(db,"SELECT id FROM shifts WHERE branch_id='gulberg' AND closed IS NULL"))
})
