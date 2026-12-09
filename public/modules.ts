type Data=Record<string,any>
type Option=[string,string]
type Ui={
  state:()=>Data;
  heading:(kicker:string,title:string,copy:string,actions?:string)=>string;
  safe:(value:unknown)=>string; money:(value:number)=>string;
  clock:(value:number)=>string; day:(value:number)=>string;
  button:(text:string,action:string,style?:string,icon?:string,attributes?:string)=>string;
  field:(name:string,title:string,options?:string,type?:string)=>string;
  select:(name:string,title:string,options:Option[])=>string;
  boxForm:(fields:string,cta:string)=>string;
  dialog:(title:string,content:string,type?:string,submit?:(form:FormData)=>unknown,wide?:boolean)=>void;
  action:(data:Data,message?:string)=>Promise<Data>;
  submit:(data:Data)=>Promise<Data>;
  api:(url:string,data?:Data)=>Promise<Data>;
  goto:(url:string)=>void;
  close:()=>void; refresh:()=>Promise<void>; resetBranch:()=>void;
  announce:(description:string,error?:boolean)=>void;
}
const spans:Record<string,Option[]>={
  inventory:[['items','Stock'],['recipes','Recipes'],['suppliers','Suppliers'],['purchases','Purchasing'],['movements','Movements']],
  bookings:[['reservations','Reservations'],['waitlist','Waitlist']],
  customers:[['directory','Directory'],['loyalty','Loyalty']],
  channels:[['orders','Orders'],['links','Order links']],
  finance:[['payments','Payments'],['settlements','Settlements'],['fiscal','Fiscal records'],['exports','Exports']],
  settings:[['branch','Branch settings'],['teams','Team and access'],['locations','Locations']],
  admin:[['organizations','Organizations'],['support','Support sessions']],
}
const titles:Data={
  inventory:['BACK OF HOUSE','Inventory','Track ingredients, stock movements, purchases and the recipes that consume them.'],
  bookings:['FRONT OF HOUSE','Guest bookings','Manage reservations and seat parties from the waitlist.'],
  customers:['GUEST MANAGEMENT','Guest directory','Manage consent, update guest records and track loyalty points.'],
  channels:['RESTAURANT OPERATIONS','Order channels','Manage pickup, delivery and kiosk orders from the same branch.'],
  finance:['RESTAURANT OPERATIONS','Finance','Match terminal batches, review exceptions and export accounting records.'],
  settings:['RESTAURANT OPERATIONS','Settings','Configure your branches, devices, team and payment methods.'],
  admin:['MEZLO POS','Platform operations','Onboard organizations and open time-limited support sessions.'],
}
const format = (n:number) => new Intl.NumberFormat('en-PK',{maximumFractionDigits:3}).format(n/1000)
const q = (f:FormData,key='qty')=>Math.round(Number(f.get(key))*1000)
const pkr = (f:FormData,key='amount')=>Math.round(Number(f.get(key))*100)
const str = (f:FormData,key:string)=>String(f.get(key)??'')
const fullDate=(timestamp:number)=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Karachi',dateStyle:'short',timeStyle:'short'}).format(timestamp).replace(' ','T')
const route = (module:string,sub:string)=>'/'+module+'/'+sub
const pretty=(value:string)=>String(value).replaceAll('-',' ').replaceAll('_',' ')
const empty=(message:string)=>'<p class="module-empty">'+message+'</p>'
export const roles = ['manager','owner','server','cashier','kitchen','host','inventory','finance','dispatcher','platform']

export function mountModules(u:Ui) {
  const {safe:s,button:b,money:m,field,select,boxForm,dialog}=u
  const info=()=>u.state()
  const idAttr=(id:string)=>'data-id="'+s(id)+'"'
  const btn=(name:string,cmd:string,key?:string,kind='secondary')=>b(name,cmd,kind,undefined,key?idAttr(key):'')
  const pill=(value:string)=>'<span class="module-pill '+s(value)+'">'+s(pretty(value))+'</span>'
  const row=(name:string,details:string,actions='',value='')=>'<div class="module-row"><div><strong>'+s(name)+'</strong>'+(details?'<small>'+s(details)+'</small>':'')+'</div>'+ (value?'<div class="module-value">'+value+'</div>':'')+'<div class="module-actions">'+actions+'</div></div>'
  const card=(name:string,contents:string)=>'<section class="info-card module-card"><h2>'+s(name)+'</h2>'+contents+'</section>'
  const check=(name:string,label:string,checked=false)=>'<label class="check-input"><input type="checkbox" name="'+s(name)+'" '+(checked?'checked':'')+'> '+s(label)+'</label>'
  const action=(name:string,record:Data,message='Saved.')=>u.action({action:name,...record},message)
  const open=(title:string,fields:string,cta:string,submit:(form:FormData)=>unknown,wide=false)=>dialog(title,boxForm(fields,cta),'module',submit,wide)
  const input=(name:string,label:string,value='',attrs='required',type='text')=>field(name,label,attrs+' value="'+s(value)+'"',type)
  const qty=(name:string,label:string,value='',attrs='required min="0" step=".001"')=>input(name,label,value,attrs,'number')
  const amount=(name:string,label:string,value='',attrs='required min="0" step=".01"')=>input(name,label,value,attrs,'number')
  const options=(items:Data[],label='name'):Option[]=>items.map(i=>[i.id,i[label]])
  const statuses=(value:string,items:string[]):Option[]=>[[value,'Choose a status'],...items.map((i):Option=>[i,pretty(i)])]
  const active=(items:Data[])=>items.filter(x=>x.active)
  const master=(items:Data[],id:string)=>items.find(x=>x.id===id)
  const confirm=(title:string,copy:string,cta:string,submit:()=>unknown)=>open(title,'<p>'+s(copy)+'</p>',cta,submit)
  const moduleNav=(name:string,sub:string)=>'<nav class="module-tabs" aria-label="'+s(name)+' sections">'+spans[name].map(([slug,label])=>'<a href="'+route(name,slug)+'" data-page="'+name+'/'+slug+'" '+(sub===slug?'aria-current="page"':'')+'>'+s(label)+'</a>').join('')+'</nav>'
  const allowed=(name:string)=>{
    const v=info()
    return name==='inventory'?Boolean(v.inventory):name==='bookings'?Boolean(v.bookings):name==='customers'?Boolean(v.contacts):
      name==='channels'?Boolean(v.channels):name==='finance'?Boolean(v.finance):name==='settings'?['owner','manager'].includes(v.actor.role):
      name==='admin'?v.actor.role==='platform':false
  }
  const inventory=()=>info().inventory
  const purchasing=()=>inventory().purchases
  const config=()=>info().workspace
  const platform=()=>info().platform
  const finance=()=>info().finance

  function stock(sub:string){
    const data=inventory()
    if(sub==='items')return card('Ingredient stock',data.items.map((i:Data)=>row(i.name,
      'Minimum '+format(i.minimum)+' '+i.unit,btn('Edit','stockEdit',i.id)+btn(i.active?'Archive':'Restore','stockArchive',i.id),
      '<strong>'+format(i.quantity)+' '+s(i.unit)+'</strong>'+pill(!i.active?'archived':i.quantity<=i.minimum?'low stock':'in stock'))).join('')||empty('Add an ingredient to start tracking stock.'))
    if(sub==='suppliers')return card('Suppliers',data.suppliers.map((i:Data)=>row(i.name,i.contact,btn('Edit','supplierEdit',i.id)+btn(i.active?'Archive':'Restore','supplierArchive',i.id),pill(i.active?'active':'archived'))).join('')||empty('No suppliers yet.'))
    if(sub==='recipes')return card('Recipe ingredients',data.recipes.map((i:Data)=>row(i.menu_name,i.ingredient+' · '+format(i.quantity)+' '+i.unit+' per serving',btn('Edit','recipeEdit',i.menu_id+'|'+i.ingredient_id)+btn('Remove','recipeRemove',i.menu_id+'|'+i.ingredient_id))).join('')||empty('Add recipe ingredients to track consumption when a check closes.'))
    if(sub==='purchases')return card('Purchase orders',data.purchases.map((i:Data)=>'<details class="purchase"><summary><span><strong>'+s(i.supplier)+'</strong><small>'+s(i.reference||u.day(i.created))+'</small></span>'+pill(i.status)+'</summary>'+
      i.lines.map((l:Data)=>row(l.ingredient,format(l.quantity)+' '+l.unit,'',m(l.cost))).join('')+'<div class="module-actions">'+
      (i.status==='draft'?btn('Edit','purchaseEdit',i.id)+btn('Mark ordered','purchaseStatus',i.id+'|ordered'):'')+
      (i.status==='ordered'?btn('Receive stock','purchaseStatus',i.id+'|received','primary'):'')+
      (['draft','ordered'].includes(i.status)?btn('Cancel','purchaseStatus',i.id+'|cancelled'):'')+'</div></details>').join('')||empty('No purchase orders yet.'))
    return card('Recent movements',data.movements.map((i:Data)=>row(i.ingredient,pretty(i.kind)+' · '+u.day(i.created)+' · '+i.reason,'',
      '<strong>'+(i.quantity>0?'+':'')+format(i.quantity)+' '+s(i.unit)+'</strong>')).join('')||empty('No stock movements yet.'))
  }

  function bookings(sub:string){
    const kind=sub==='waitlist'?'waitlist':'reservation'
    const relevant=info().bookings.filter((r:Data)=>r.kind===kind)
    const list=relevant.map((r:Data)=>{
      const openStatus=['requested','waiting','confirmed'].includes(r.status)
      return row(r.name,r.covers+' guests · '+u.day(r.slot)+' '+u.clock(r.slot)+(r.table_label?' · Table '+r.table_label:'')+(r.note?' · '+r.note:''),
        (openStatus?btn('Edit','bookingEdit',r.id):'')+
        (r.status==='requested'?btn('Confirm','bookingFlow',r.id+'|confirmed','primary'):'')+
        (['waiting','confirmed'].includes(r.status)?btn('Seat','bookingSeat',r.id,'primary'):'')+
        (r.status==='confirmed'?btn('No show','bookingFlow',r.id+'|no-show'):'')+
        (openStatus?btn('Cancel','bookingFlow',r.id+'|cancelled'):''),pill(r.status))
    }).join('')
    return card(kind==='waitlist'?'Waitlist parties':'Reservation requests',list||empty(kind==='waitlist'?'No parties on the waitlist.':'No reservations yet.'))
  }
  function contacts(sub:string){
    return card(sub==='loyalty'?'Loyalty balances':'Guest records',info().contacts.filter((c:Data)=>sub!=='loyalty'||c.consent&&!c.archived).map((c:Data)=>
      (sub==='loyalty'?'<details class="purchase"><summary><span><strong>'+s(c.name)+'</strong><small>'+c.points+' points</small></span>'+pill('opted in')+'</summary>'+
        c.history.map((h:Data)=>row(h.reason,u.day(h.created),'','<strong>'+s(h.points)+'</strong>')).join('')+'<div class="module-actions">'+btn('Adjust points','points',c.id)+'</div></details>':
        row(c.name,c.phone,btn('Edit','contactEdit',c.id)+(!c.archived&&c.consent?btn('Points','points',c.id):'')+btn(c.archived?'Restore':'Archive','contactArchive',c.id),pill(c.archived?'archived':c.consent?'opted in':'no consent')))).join('')||empty('No eligible guests in this view.'))
  }
  function channels(sub:string) {
    if(sub==='links'){
      const branch=info().branch
      const config=JSON.parse(branch.channels)
      return card('Guest ordering links',[
        ['pickup','Pickup, delivery and reservations','/shop/'+branch.id],
        ['kiosk','Self-service kiosk','/kiosk/'+branch.id],
      ].map(([key,name,href])=>row(name,config[key]?'Share this link or open it on a test device.':'Enable the channel in branch settings.',config[key]||key==='pickup'?'<a class="btn secondary" href="'+s(href)+'" target="_blank" rel="noopener">Open page</a>':'')).join(''))
    }
    const transitions:Data={received:['accepted','cancelled'],accepted:['ready','cancelled'],ready:['completed','cancelled'],'out-for-delivery':['completed']}
    return card('Fulfillment queue',info().channels.map((o:Data)=>{
      const next=o.status==='ready'&&o.channel==='delivery'?['out-for-delivery','cancelled']:transitions[o.status]||[]
      const actions=next.map((value:string)=>btn(({accepted:'Accept',ready:'Mark ready',completed:'Complete','out-for-delivery':'Dispatch',cancelled:'Cancel'} as Data)[value],'channelStatus',o.id+'|'+value,value==='cancelled'?'secondary':'primary')).join('')
      const view=['manager','owner','cashier'].includes(info().actor.role)&&o.check_status==='open'?btn('Open check','channelCheck',o.check_id):''
      return row(o.customer,pretty(o.channel)+' · '+u.clock(o.created)+(o.external_ref?' · '+pretty(o.source)+' '+o.external_ref:'')+(o.address?' · '+o.address:'')+(o.contact?' · '+o.contact:''),view+actions,pill(o.status))
    }).join('')||empty('Orders placed through pickup, delivery and the kiosk appear here.'))
  }
  function ledger(sub:string){
    const data=finance()
    if(sub==='payments')return card('Pending and unmatched payments',data.payments.map((i:Data)=>row((i.reference||i.id.slice(0,8))+' · '+pretty(i.method),
      u.day(i.created)+' · '+u.clock(i.created)+(i.refunded?' · '+m(i.refunded)+' refunded':''),'',pill(i.status)+' <strong>'+m(i.amount+i.tip)+'</strong>')).join('')||empty('No unmatched or pending payments.'))
    if(sub==='settlements')return card('Settlement batches',data.batches.map((i:Data)=>row(i.reference,pretty(i.method)+' · '+i.settled_date+' · '+i.payment_count+' payments · Expected net '+m(i.expected_gross-i.fee)+(i.note?' · '+i.note:''),
      i.status==='exception'?btn('Review exception','settlementReview',i.id):'',pill(i.status)+' <strong>'+m(i.landed)+'</strong>')).join('')||empty('Match confirmed terminal or demo payments to a settlement batch.'))
    if(sub==='fiscal')return '<div class="settings-grid">'+card('Invoice previews',(info().fiscal||[]).map((f:Data)=>row(f.id.slice(0,8),u.day(f.created),'',pill(f.status))).join('')+empty('These previews contain demo fiscal records.'))+
      card('Credit-note previews',data.credits.map((a:Data)=>row(a.id.slice(0,8),u.day(a.created),'',pill(a.status)+' <strong>'+m(a.amount)+'</strong>')).join('')||empty('No refund credit-note previews.'))+'</div>'
    return card('Accounting exports',row('Closed-check ledger','Sales, tax, delivery charges, tenders, tips and refunds in PKR. Dates use Asia/Karachi.','<a class="btn primary" href="/api/accounting.csv">Download CSV</a>'))
  }
  function branchSettings(sub:string){
    const w=config()
    if(sub==='teams')return card('Branch team',w.team.map((member:Data)=>row(member.name,member.username,
      member.id===info().actor.id?'':btn('Change role','teamEdit',member.id)+btn('Remove access','teamRemove',member.id),pill(member.role))).join('')||empty('No staff at this branch.'))
    if(sub==='locations')return card('Locations',w.branches.map((location:Data)=>row(location.name,location.city,
      (info().actor.role==='owner'?btn('Edit','branchEdit',location.id):'')+
      (info().actor.role==='owner'&&location.id!==info().branch.id?btn(location.active?'Archive':'Restore','branchArchive',location.id)+(location.active?btn('Switch','switchBranch',location.id,'primary'):''):''),pill(location.active?'active':'archived'))).join(''))
    return ''
  }
  function admin(sub:string) {
    const p=platform()
    if(sub==='organizations')return card('Organizations',p.organizations.map((o:Data)=>row(o.name,o.branches+' active branches · '+o.features.length+' enabled modules',btn('Edit plan and access','platformEdit',o.id),pill(o.plan))).join(''))
    return card('Audit-backed support access',p.grants.map((g:Data)=>{
      const active=!g.revoked&&g.expires>Date.now()
      return row(g.name,g.reason+' · Until '+u.clock(g.expires),active?btn('Run diagnostics','platformDiagnostics',g.id)+btn('End access','platformRevoke',g.id):'',pill(active?'active':g.revoked?'revoked':'expired'))
    }).join('')||empty('Start a support session with a branch and a reason.'))
  }
  function page(name:string,requested:string,fallback:()=>string){
    if(!allowed(name))return u.heading('WORKSPACE','Access unavailable','This module is unavailable for your current role or branch.')
    const sub=spans[name].some(([key])=>requested===key)?requested:spans[name][0][0]
    const top:Record<string,string>={
      'inventory/items':btn('Record movement','stockMove')+btn('Add ingredient','stockEdit',undefined,'primary'),
      'inventory/suppliers':btn('Add supplier','supplierEdit',undefined,'primary'),
      'inventory/recipes':btn('Add recipe ingredient','recipeEdit',undefined,'primary'),
      'inventory/purchases':btn('New purchase order','purchaseEdit',undefined,'primary'),
      'inventory/movements':btn('Record movement','stockMove',undefined,'primary'),
      'bookings/reservations':btn('New reservation','bookingEdit','reservation','primary'),
      'bookings/waitlist':btn('Add party','bookingEdit','waitlist','primary'),
      'customers/directory':btn('Add guest','contactEdit',undefined,'primary'),
      'channels/orders':info().demo&&['owner','manager','dispatcher'].includes(info().actor.role)?btn('Simulate marketplace order','marketplaceImport',undefined,'secondary'):'',
      'finance/settlements':info().actor.role==='cashier'?'':btn('Record settlement','settlementCreate',undefined,'primary'),
      'settings/teams':btn('Add staff','teamEdit',undefined,'primary'),
      'settings/locations':info().actor.role==='owner'?btn('Add location','branchEdit',undefined,'primary'):'',
      'admin/organizations':btn('Onboard organization','platformEdit',undefined,'primary'),
      'admin/support':btn('Start support session','platformStart',undefined,'primary'),
    }
    if(name==='settings'&&sub==='branch')return moduleNav(name,sub)+fallback()
    const [tag,title,summary]=titles[name]
    const body=name==='inventory'?stock(sub):name==='bookings'?bookings(sub):name==='customers'?contacts(sub):
      name==='channels'?channels(sub):name==='finance'?ledger(sub):name==='settings'?branchSettings(sub):admin(sub)
    return u.heading(tag,title,summary,top[name+'/'+sub]||'')+moduleNav(name,sub)+body
  }
  function ordered(items:Option[],sel:string|undefined){
    return [...items].sort(([a],[b])=>Number(b===sel)-Number(a===sel))
  }
  const commands:Record<string,(key:string)=>unknown>={
    stockEdit:key=>{
      const i=master(inventory().items,key)
      open(i?'Edit ingredient':'Add ingredient',input('name','Ingredient name',i?.name)+input('unit','Unit (kg, L, pieces)',i?.unit||'kg')+
        qty('minimum','Low stock threshold',String((i?.minimum??0)/1000)), 'Save ingredient',
        f=>action('stockItemSave',{id:key,name:str(f,'name'),unit:str(f,'unit'),minimum:q(f,'minimum')}))
    },
    stockArchive:key=>{
      const i=master(inventory().items,key)!
      confirm(i.active?'Archive ingredient':'Restore ingredient',i.active?'Stock history stays available.':'This ingredient can be used again.',
        i.active?'Archive':'Restore',()=>action('stockItemArchive',{id:key}))
    },
    stockMove:()=>{
      open('Record stock movement',select('ingredient','Ingredient',options(active(inventory().items)))+
        select('kind','Movement',[['count','Count actual stock'],['waste','Record waste']])+qty('qty','Quantity in the ingredient’s unit')+
        input('reason','Reason'), 'Save movement',f=>action('stockMove',{ingredient:str(f,'ingredient'),kind:str(f,'kind'),quantity:q(f),reason:str(f,'reason')}))
    },
    supplierEdit:key=>{
      const row=master(inventory().suppliers,key)
      open(row?'Edit supplier':'Add supplier',input('name','Supplier name',row?.name)+input('contact','Contact or reference',row?.contact,''),'Save supplier',
        f=>action('stockSupplierSave',{id:key,name:str(f,'name'),contact:str(f,'contact')}))
    },
    supplierArchive:key=>action('stockSupplierArchive',{id:key}),
    recipeEdit:key=>{
      const [menu,ingredient]=key.split('|')
      const item=inventory().recipes.find((i:Data)=>i.menu_id===menu&&i.ingredient_id===ingredient)
      open(item?'Edit recipe quantity':'Add recipe ingredient',
        (item?'<input type="hidden" name="menu" value="'+s(menu)+'"><input type="hidden" name="ingredient" value="'+s(ingredient)+'"><p>'+s(item.menu_name)+' · '+s(item.ingredient)+'</p>':
          select('menu','Menu item',options(info().menu,'en'))+select('ingredient','Ingredient',options(active(inventory().items))))+
        qty('qty','Quantity per serving',item?String(item.quantity/1000):'','required min=".001" step=".001"'),
        'Save ingredient',f=>action('stockRecipeSave',{menu:str(f,'menu'),ingredient:str(f,'ingredient'),quantity:q(f)}))
    },
    recipeRemove:key=>{
      const [menu,ingredient]=key.split('|')
      confirm('Remove recipe ingredient','Future closed checks will no longer consume this ingredient.','Remove',
        ()=>action('stockRecipeRemove',{menu,ingredient}))
    },
    purchaseEdit:key=>{
      const order=master(purchasing(),key)
      const ingredients:Option[]=[['','Choose ingredient'],...options(active(inventory().items))]
      const fields=Array.from({length:30},(_,i)=>{
        const l=order?.lines[i]
        return '<div class="inline-fields" '+(i>=Math.max(3,order?.lines.length||0)?'hidden':'')+' data-purchase-line="'+i+'">'+select('ingredient'+i,'Ingredient',ordered(ingredients,l?.ingredient_id||''))+
          qty('qty'+i,'Quantity',l?String(l.quantity/1000):'','min=".001" step=".001"')+amount('cost'+i,'Line cost (PKR)',l?String(l.cost/100):'','min="0" step=".01"')+'</div>'
      }).join('')
      open(order?'Edit purchase':'New purchase order',select('supplier','Supplier',ordered(options(active(inventory().suppliers)),order?.supplier_id))+
        input('reference','Supplier reference',order?.reference,'')+fields+btn('Add another line','purchaseLine'),'Save draft',f=>{
          const lines=Array.from({length:30},(_,i)=>({ingredient:str(f,'ingredient'+i),quantity:q(f,'qty'+i),cost:pkr(f,'cost'+i)})).filter(l=>l.ingredient)
          return action('stockPurchaseSave',{id:key,supplier:str(f,'supplier'),reference:str(f,'reference'),lines})
        },true)
    },
    purchaseLine:()=>{
      const next=document.querySelector<HTMLElement>('dialog [data-purchase-line][hidden]')
      if(next)next.hidden=false
      else u.announce('All 30 lines are visible.')
    },
    purchaseStatus:key=>{
      const [id,status]=key.split('|')
      confirm('Update purchase order','Move this order to '+pretty(status)+'.',status==='received'?'Receive stock':'Confirm',()=>action('stockPurchaseStatus',{id,status}))
    },
    bookingEdit:key=>{
      const row=master(info().bookings,key)
      const kind=row?.kind||key
      const date=row?fullDate(row.slot):fullDate(Date.now()+3600000)
      open(row?'Edit booking':kind==='waitlist'?'Add to waitlist':'New reservation',input('name','Guest name',row?.name)+
        input('contact','Phone (optional)',row?.contact,'','tel')+qty('covers','Guests',String(row?.covers||2),'required min="1" max="40" step="1"')+
        (kind==='reservation'?input('slot','Reservation in Asia/Karachi',date,'required','datetime-local'):'')+input('note','Note',row?.note,''),
        'Save booking',f=>action('bookingSave',{id:row?.id,kind,name:str(f,'name'),contact:str(f,'contact'),covers:Number(f.get('covers')),slot:kind==='reservation'?Date.parse(str(f,'slot')+'+05:00'):null,note:str(f,'note')}))
    },
    bookingFlow:key=>{const [id,status]=key.split('|');return confirm('Update booking','Move this booking to '+pretty(status)+'.','Confirm',()=>action('bookingStatus',{id,status}))},
    bookingSeat:key=>{
      const r=master(info().bookings,key)!
      const tables=info().tables.filter((x:Data)=>x.active&&x.seats>=r.covers&&!info().occupancy.includes(x.id))
      if(!tables.length)return u.announce('No available table fits this party.',true)
      open('Seat '+r.name,select('table','Table',tables.map((t:Data):Option=>[t.id,'Table '+t.label+' · '+t.seats+' seats'])),
        'Seat and open check',f=>action('bookingStatus',{id:key,status:'seated',table:str(f,'table')},'Party seated and check opened.'))
    },
    contactEdit:key=>{
      const row=master(info().contacts,key)
      open(row?'Edit guest':'Add guest',input('name','Guest name',row?.name)+input('phone','Phone',row?.phone,'required','tel')+
        check('consent','Guest explicitly agreed to loyalty and offers',Boolean(row?.consent)),'Save guest',
        f=>action('contactSave',{id:key,name:str(f,'name'),phone:str(f,'phone'),consent:f.has('consent')}))
    },
    contactArchive:key=>confirm('Update guest record','Archiving or restoring a contact clears marketing consent.','Confirm',()=>action('contactArchive',{id:key})),
    points:key=>open('Adjust loyalty points',qty('points','Points to add or deduct','','required min="-100000" max="100000" step="1"')+
      input('reason','Reason'),'Save points',f=>action('contactLoyalty',{id:key,points:Number(f.get('points')),reason:str(f,'reason')})),
    channelStatus:key=>{
      const [id,status]=key.split('|')
      return status==='cancelled'?confirm('Cancel order','This stops fulfillment and closes the unpaid check with no sale.','Cancel order',()=>action('channelStatus',{id,status})):
        action('channelStatus',{id,status},'Fulfillment updated.')
    },
    marketplaceImport:()=>{
      const items=(info().menu||[]).filter((i:Data)=>i.published&&i.available)
      if(!items.length)return u.announce('A published menu is required to simulate an order.',true)
      open('Simulate marketplace order','<p>Use sample information. This simulates a delivery order from a marketplace.</p>'+
        input('reference','Sample order reference')+input('customer','Sample guest name')+input('address','Sample delivery address')+
        select('item','Menu item',options(items,'en'))+qty('quantity','Quantity','1','required min="1" max="24" step="1"'),
        'Import sample order',f=>{
          const item=master(items,str(f,'item'))!
          const modifiers=Object.fromEntries(item.modifiers.filter((group:Data)=>group.required).map((group:Data)=>[group.id,group.options[0].id]))
          return action('channelDemoImport',{reference:str(f,'reference'),customer:str(f,'customer'),address:str(f,'address'),
            items:[{id:item.id,quantity:Number(f.get('quantity')),modifiers}]},'Marketplace sample is in the fulfillment queue.')
        })
    },
    settlementCreate:()=>{
      const payments=finance().payments.filter((p:Data)=>p.status==='confirmed')
      if(!payments.length)return u.announce('No confirmed unmatched payments yet.',true)
      open('Record settlement batch',select('method','Method',[['terminal','Bank terminal'],['demo','Demo digital']])+input('reference','Batch or bank reference')+
      input('date','Settlement date',fullDate(Date.now()).slice(0,10),'required','date')+amount('fee','Processing fees (PKR)','0')+amount('landed','Net received (PKR)')+input('note','Note (optional)','','')+
      '<fieldset><legend>Match confirmed payments</legend>'+payments.map((p:Data)=>check('pay_'+p.id,pretty(p.method)+' · '+(p.reference||p.id.slice(0,8))+' · '+m(p.amount+p.tip-p.refunded))).join('')+'</fieldset>',
      'Save settlement',f=>action('settlementSave',{method:str(f,'method'),reference:str(f,'reference'),date:str(f,'date'),fee:pkr(f,'fee'),landed:pkr(f,'landed'),note:str(f,'note'),payments:payments.filter((p:Data)=>f.has('pay_'+p.id)).map((p:Data)=>p.id)}),true)
    },
    settlementReview:key=>open('Resolve settlement exception',input('note','Reconciliation decision or evidence'),'Mark reviewed',f=>action('settlementStatus',{id:key,note:str(f,'note')})),
    teamEdit:key=>{
      const member=master(config().team,key)
      const roles:Option[]=['manager','server','cashier','kitchen','finance','host','inventory','dispatcher',...(info().actor.role==='owner'?['owner']:[])].map(x=>[x,pretty(x)])
      open(member?'Change branch role':'Add branch staff',(member?'<p>'+s(member.name)+'</p>':
        input('name','Name')+input('username','Username')+input('password','Temporary password','','required minlength="12" maxlength="128"','password'))+
        select('role','Branch role',ordered(roles,member?.role)),'Save staff',
      f=>action('teamSave',{id:key,name:str(f,'name'),username:str(f,'username'),password:str(f,'password'),role:str(f,'role')}))
    },
    teamRemove:key=>confirm('Remove branch access','This ends the staff member’s sessions at this branch.','Remove access',()=>action('teamRemove',{id:key})),
    branchEdit:key=>{
      const row=master(config().branches,key)
      open(row?'Edit branch':'Add branch',input('name','Branch name',row?.name)+input('city','City',row?.city||'Lahore'),'Save branch',
        f=>action('branchSave',{id:key,name:str(f,'name'),city:str(f,'city')}))
    },
    branchArchive:key=>confirm('Update branch','Archived branches are unavailable to staff and guests.','Confirm',()=>action('branchArchive',{id:key})),
    switchBranch:async key=>{
      await u.api('/api/branch',{branch:key})
      u.close()
      u.resetBranch()
      await u.refresh()
      u.announce('Branch switched.')
    },
    channelConfig:()=>{
      const current=JSON.parse(info().branch.channels)
      open('Configure public channels',check('pickup','Direct pickup',current.pickup)+check('delivery','Direct delivery',current.delivery)+
        check('kiosk','Counter kiosk',current.kiosk)+amount('fee','Delivery fee (PKR)',String(info().branch.delivery_fee/100)),'Save channels',
        f=>action('channelConfig',{pickup:f.has('pickup'),delivery:f.has('delivery'),kiosk:f.has('kiosk'),fee:pkr(f,'fee')}))
    },
    paymentConfig:()=>{
      const methods=JSON.parse(info().branch.payment_methods)
      open('Configure payment methods',check('cash','Counter cash',methods.includes('cash'))+check('terminal','Record bank-terminal payments',methods.includes('terminal'))+
        check('demo','Simulated digital checkout',methods.includes('demo')),'Save methods',
        f=>action('paymentConfig',{cash:f.has('cash'),terminal:f.has('terminal'),demo:f.has('demo')}))
    },
    platformEdit:key=>{
      const row=master(platform().organizations,key)
      const list=['inventory','bookings','contacts','channels','reconciliation']
      open(row?'Edit organization access':'Onboard organization',input('name','Organization name',row?.name)+select('plan','Plan',ordered([['pilot','Pilot'],['core','Core'],['pro','Pro']],row?.plan))+
        list.map(k=>check('ft_'+k,pretty(k),row?row.features.includes(k):true)).join('')+
        (row?'':input('branchName','First branch name')+input('city','City','Lahore')+input('ownerName','Owner name')+input('ownerUsername','Owner username')+
          input('ownerPassword','Temporary password','','required minlength="12" maxlength="128"','password')),
        row?'Save organization':'Create organization',f=>action('platformSave',{id:key,name:str(f,'name'),plan:str(f,'plan'),features:list.filter(k=>f.has('ft_'+k)),
          branchName:str(f,'branchName'),city:str(f,'city'),ownerName:str(f,'ownerName'),ownerUsername:str(f,'ownerUsername'),ownerPassword:str(f,'ownerPassword')}))
    },
    platformStart:()=>open('Start support session',select('branch','Branch',options(active(platform().branches)))+input('reason','Reason for access'),
      'Authorize diagnostics for 30 minutes',f=>action('platformSupport',{id:str(f,'branch'),reason:str(f,'reason')})),
    platformDiagnostics:async key=>{
      const result=await u.submit({action:'platformDiagnostics',id:key})
      dialog('Branch diagnostics',row('Pending payments','','',s(result.pendingPayments))+row('Settlement exceptions','','',s(result.settlementExceptions))+
        row('Demo fiscal previews','','',s(result.fiscalPreviews)),'module')
    },
    platformRevoke:key=>action('platformRevoke',{id:key},'Support session ended.'),
    tableEdit:key=>{
      const t=master(info().tables,key)!
      open('Edit table',input('name','Table label',t.label)+input('zone','Floor area',t.zone)+qty('seats','Seats',String(t.seats),'required min="1" max="40" step="1"'),
        'Save table',f=>action('settingsTable',{id:key,name:str(f,'name'),zone:str(f,'zone'),seats:Number(f.get('seats'))}))
    },
    tableArchive:key=>confirm('Update table','Close the table before modifying active access.','Confirm',()=>action('settingsTable',{id:key,archive:true})),
    tableRotate:key=>confirm('Replace table QR','The existing printed QR will stop opening this table. Print the replacement after saving.','Replace QR',()=>action('settingsTable',{id:key,rotate:true})),
    stationEdit:key=>{
      const i=master(info().stations,key)!
      open('Edit station',input('name','Station name',i.name),'Save station',f=>action('settingsStation',{id:key,name:str(f,'name')}))
    },
    stationArchive:key=>action('settingsStation',{id:key,archive:true}),
    deviceEdit:key=>{
      const i=JSON.parse(info().branch.devices).map((d:Data,index:number)=>({...d,id:d.id||'legacy-'+index})).find((d:Data)=>d.id===key)
      open('Edit device record',input('name','Device label',i?.name)+input('kind','Device type',i?.kind),'Save device',f=>action('settingsDevice',{id:key,name:str(f,'name'),kind:str(f,'kind')}))
    },
    deviceRemove:key=>confirm('Remove device record','This removes the saved record from branch settings.','Remove record',()=>action('settingsDevice',{id:key,remove:true})),
    taxRemove:key=>confirm('Remove future tax profile','The branch’s effective profile is preserved.','Remove future profile',()=>action('settingsTax',{id:key})),
    receiptShare:async key=>{
      const result=await u.submit({action:'receiptShare',id:key})
      const link=location.origin+result.path
      const phoneField=input('phone','WhatsApp number with country code','','required','tel')
      dialog('Share receipt','<p>Share this link with the guest who paid.</p><p class="copy-url"><a href="'+s(link)+'" target="_blank" rel="noopener">'+s(link)+'</a></p>'+
        boxForm(phoneField+check('permission','The guest requested this receipt over WhatsApp'),'Open WhatsApp draft')+
        '<div class="module-actions">'+btn('Revoke receipt link','receiptRevoke',key)+'</div>',
        'module',f=>{
          if(!f.has('permission'))throw Error('Confirm the guest requested a WhatsApp receipt.')
          const number=str(f,'phone').replace(/[^0-9]/g,'')
          if(number.length<8||number.length>15)throw Error('Enter a number with the country code.')
          window.open('https://wa.me/'+number+'?text='+encodeURIComponent('Here is your restaurant receipt: '+link),'_blank','noopener')
        })
    },
    receiptRevoke:key=>confirm('Revoke receipt link','The guest will no longer be able to access this shared receipt.','Revoke link',()=>action('receiptRevoke',{id:key})),
  }
  return {allowed,page,commands,has:(name:string)=>Boolean(spans[name])}
}
