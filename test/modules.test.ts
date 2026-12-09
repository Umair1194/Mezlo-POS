import assert from 'node:assert/strict'
import test from 'node:test'
import { inventoryAction, inventoryData } from '../src/inventory.ts'
import { accountingRows, bookData, channelData, contactsData, createFulfillment, managementAction, platformData, reconciliationData, submitBooking } from '../src/management.ts'
import { addOrder, bill, get, run, staffAction, startCheck, withRetry } from '../src/operations.ts'
import { now, openDatabase } from '../src/store.ts'
import type { DatabaseSync } from 'node:sqlite'

const manager={id:'manager',name:'Ayesha',role:'manager',branch:'gulberg'}
const owner={id:'demo-owner',name:'Samina',role:'owner',branch:'gulberg'}
const host={id:'demo-host',name:'Nida',role:'host',branch:'gulberg'}
const inventory={id:'demo-inventory',name:'Omar',role:'inventory',branch:'gulberg'}
const finance={id:'demo-finance',name:'Sara',role:'finance',branch:'gulberg'}
const platform={id:'demo-platform',name:'Support',role:'platform',branch:'gulberg'}
const dispatcher={id:'demo-dispatcher',name:'Hamza',role:'dispatcher',branch:'gulberg'}
function fixture(t:any){
  const db=openDatabase(':memory:',true)
  t.after(()=>db.close())
  return db
}
function save(db:DatabaseSync, actor:typeof manager, action:string, params:Record<string,unknown>={}){
  const body={action,...params}
  return withRetry(db,'test:'+actor.id,crypto.randomUUID(),body,()=>managementAction(db,actor,body))
}
function stock(db:DatabaseSync, action:string, params:Record<string,unknown>={}){
  const body={action,...params}
  return withRetry(db,'inventory',crypto.randomUUID(),body,()=>inventoryAction(db,inventory,body))
}
function cutCash(db:DatabaseSync,id:string,method='cash',tip=0){
  staffAction(db,manager,{action:'payment',checkId:id,version:get(db,'SELECT version FROM checks WHERE id=?',id)!.version,method,mode:'full',reference:'SAMPLE-TERMINAL-001',tip},true)
  staffAction(db,manager,{action:'close',checkId:id},true)
}

test('purchase status adds inventory once, and the recipe is consumed at check close',t=>{
  const db=fixture(t)
  const baseline=inventoryData(db,'gulberg').items.find(i=>i.id==='flour')!.quantity
  const {id}=stock(db,'stockPurchaseSave',{supplier:'demo-supplier',reference:'PO-01',lines:[{ingredient:'flour',quantity:3000,cost:250000}]})
  stock(db,'stockPurchaseStatus',{id,status:'ordered'})
  stock(db,'stockPurchaseStatus',{id,status:'received'})
  assert.throws(()=>stock(db,'stockPurchaseStatus',{id,status:'received'}),/already moved/)
  stock(db,'stockMove',{kind:'waste',ingredient:'flour',quantity:200,reason:'Damaged sample'})
  const check=startCheck(db,'gulberg','t01',1)
  addOrder(db,get(db,'SELECT * FROM checks WHERE id=?',check.checkId)!,[{id:'naan',quantity:2}],'staff')
  cutCash(db,check.checkId)
  assert.equal(inventoryData(db,'gulberg').items.find(i=>i.id==='flour')!.quantity,baseline+3000-200-250)
  assert.throws(()=>stock(db,'stockItemArchive',{id:'flour'}),/recipes/)
  stock(db,'stockRecipeRemove',{menu:'naan',ingredient:'flour'})
  stock(db,'stockItemArchive',{id:'flour'})
  assert.equal(inventoryData(db,'gulberg').items.find(i=>i.id==='flour')!.active,0)
  assert.throws(()=>save(db,host,'teamSave',{id:'manager',role:'server'}),/role/)
})

test('a reservation and waitlist can be seated only into a qualified free table',t=>{
  const db=fixture(t)
  const newBooking=submitBooking(db,'gulberg',{kind:'reservation',name:'Sample party',covers:2,slot:now()+3600000,contact:'03000000001'},true)
  save(db,host,'bookingStatus',{id:newBooking.id,status:'confirmed'})
  assert.throws(()=>save(db,host,'bookingStatus',{id:newBooking.id,status:'seated',table:'t04'}),/already occupied/)
  save(db,host,'bookingStatus',{id:newBooking.id,status:'seated',table:'t01'})
  const seated=bookData(db,'gulberg').find(row=>row.id===newBooking.id)!
  assert.equal(seated.table_label,'01')
  assert.equal(seated.status,'seated')
  assert.ok(seated.check_id)
  const {id}=save(db,host,'bookingSave',{kind:'waitlist',name:'Walk-in sample',covers:5})
  assert.throws(()=>save(db,host,'bookingStatus',{id,status:'seated',table:'t03'}),/enough seats/)
  save(db,host,'bookingStatus',{id,status:'seated',table:'t12'})
  assert.equal(bookData(db,'gulberg').find(row=>row.id===id)!.status,'seated')
})

test('fulfillment, consent and private receipt links follow the check lifecycle',t=>{
  const db=fixture(t)
  save(db,manager,'channelConfig',{pickup:true,delivery:true,kiosk:true,fee:15000})
  const check=startCheck(db,'gulberg',null,1,'delivery')
  run(db,'UPDATE checks SET service_fee=? WHERE id=?',15000,check.checkId)
  addOrder(db,get(db,'SELECT * FROM checks WHERE id=?',check.checkId)!,[{id:'chai',quantity:1}],'delivery')
  const grant=createFulfillment(db,'gulberg',check.checkId,{channel:'delivery',customer:'Demo Guest',contact:'03000000002',address:'Demo Lane',consent:true})
  assert.ok(grant.length>20)
  const record=channelData(db,'gulberg')[0]
  assert.equal(record.status,'received')
  assert.equal(record.grant,undefined)
  const [customer]=contactsData(db,'gulberg')
  save(db,host,'contactLoyalty',{id:customer.id,points:20,reason:'Sample order'})
  assert.equal(contactsData(db,'gulberg')[0].points,20)
  save(db,host,'contactArchive',{id:customer.id})
  assert.throws(()=>save(db,host,'contactLoyalty',{id:customer.id,points:2,reason:'Example'}),/opt in/)
  for(const status of ['accepted','ready','out-for-delivery'])save(db,dispatcher,'channelStatus',{id:record.id,status})
  assert.throws(()=>save(db,dispatcher,'channelStatus',{id:record.id,status:'completed'}),/Settle and close/)
  cutCash(db,check.checkId)
  save(db,dispatcher,'channelStatus',{id:record.id,status:'completed'})
  const {path}=save(db,manager,'receiptShare',{id:check.checkId})
  assert.equal(save(db,manager,'receiptShare',{id:check.checkId}).path,path)
  save(db,manager,'receiptRevoke',{id:check.checkId})
  assert.notEqual(save(db,manager,'receiptShare',{id:check.checkId}).path,path)
})

test('settlements match principal and tips, and flag a variance for finance review',t=>{
  const db=fixture(t)
  const {checkId}=startCheck(db,'gulberg','t01',1)
  addOrder(db,get(db,'SELECT * FROM checks WHERE id=?',checkId)!,[{id:'naan',quantity:1}],'staff')
  cutCash(db,checkId,'terminal',3000)
  const view=bill(db,get(db,'SELECT * FROM checks WHERE id=?',checkId)!)
  const payment=view.payments[0]
  staffAction(db,manager,{action:'refund',checkId,paymentId:payment.id,amount:1000,tip:300,externalConfirmed:true,reason:'Demo refund'},true)
  const {id}=save(db,finance,'settlementSave',{method:'terminal',reference:'TEST-BANK-01',date:'2026-12-10',fee:1000,landed:22000,payments:[payment.id]})
  const settlement=reconciliationData(db,'gulberg').batches.find(b=>b.id===id)!
  assert.equal(settlement.expected_gross,payment.amount+3000-1300)
  assert.equal(settlement.status,'exception')
  save(db,finance,'settlementStatus',{id,note:'Demo discrepancy reviewed'})
  assert.equal(reconciliationData(db,'gulberg').batches.find(b=>b.id===id)!.status,'reviewed')
  assert.equal(reconciliationData(db,'gulberg').credits.length,1)
  assert.ok(accountingRows(db,finance).some(row=>row.includes(checkId)))
})

test('platform onboarding and organization access are scoped and audited',t=>{
  const db=fixture(t)
  assert.throws(()=>platformData(db,owner),/role/)
  const {id}=save(db,platform,'platformSave',{name:'Test Bistro',plan:'core',features:['channels','inventory'],branchName:'Test location',city:'Lahore',ownerName:'Demo Owner',ownerUsername:'testowner',ownerPassword:'test-only-password'})
  const branch=get(db,'SELECT id FROM branches WHERE org_id=?',id)!
  assert.ok(get(db,`SELECT m.role FROM branch_access m JOIN users u ON u.id=m.user_id WHERE u.username='testowner' AND m.branch_id=?`,branch.id))
  assert.throws(()=>save(db,owner,'branchSave',{id:branch.id,name:'Unauthorized branch',city:'Lahore'}),/not found/)
  const grant=save(db,platform,'platformSupport',{id:branch.id,reason:'Example connectivity check'})
  assert.ok(platformData(db,platform).grants.some(g=>g.id===grant.id&&!g.revoked))
  save(db,platform,'platformRevoke',{id:grant.id})
  assert.ok(platformData(db,platform).grants.some(g=>g.id===grant.id&&g.revoked))
})

test('kitchen corrections retain the old line and use the new recipe snapshot',t=>{
  const db=fixture(t)
  const check=startCheck(db,'gulberg','t01',2)
  const current=()=>get(db,'SELECT * FROM checks WHERE id=?',check.checkId)!
  addOrder(db,current(),[{id:'naan',quantity:2}],'staff')
  const original=bill(db,current()).lines[0]
  const correct={action:'amend',checkId:check.checkId,lineId:original.id,quantity:3,reason:'Guest changed quantity',note:'Serve warm'}
  withRetry(db,'correction','sample-correction-key',correct,()=>staffAction(db,manager,correct,true))
  const amended=bill(db,current())
  assert.equal(amended.lines.filter(l=>l.voided).length,1)
  assert.equal(amended.lines.find(l=>!l.voided)!.quantity,3)
  stock(db,'stockRecipeSave',{menu:'naan',ingredient:'flour',quantity:350})
  const before=inventoryData(db,'gulberg').items.find(i=>i.id==='flour')!.quantity
  cutCash(db,check.checkId)
  assert.equal(inventoryData(db,'gulberg').items.find(i=>i.id==='flour')!.quantity,before-375)
})

test('marketplace sample import deduplicates the external reference per branch',async t=>{
  const {importDemoMarketplace}=await import('../src/management.ts')
  const db=fixture(t)
  const sample={reference:'SAMPLE-MKT-01',customer:'Sample guest',address:'Example lane',items:[{id:'chai',quantity:1}]}
  const first=withRetry(db,'import','marketplace-first-test',sample,()=>importDemoMarketplace(db,dispatcher,sample,true))
  const retry=withRetry(db,'import','marketplace-second-test',sample,()=>importDemoMarketplace(db,dispatcher,sample,true))
  assert.equal(first.id,retry.id)
  assert.equal(channelData(db,'gulberg').length,1)
  assert.throws(()=>importDemoMarketplace(db,dispatcher,sample,false),/unavailable/)
})
