import type { DatabaseSync } from 'node:sqlite'
import { all, get, run, audit, type Actor, type Row } from './operations.ts'
import { ensure, id, now } from './store.ts'

export const text = (value: unknown, max = 120) => String(value??'').trim().slice(0,max)
export function integer(value:unknown, low:number, high:number, message='Enter a valid quantity or amount.') {
  ensure(typeof value==='number'&&Number.isSafeInteger(value)&&value>=low&&value<=high,message,400)
  return value
}

export const inventoryRoles = ['owner','manager','inventory']
const maxStock = 1_000_000_000

function ingredient(db:DatabaseSync,branch:string,value:unknown) {
  const item=get(db,'SELECT * FROM ingredients WHERE id=? AND branch_id=?',text(value),branch)
  ensure(item,'Ingredient not found.',404)
  return item
}
function supplier(db:DatabaseSync,branch:string,value:unknown) {
  const item=get(db,'SELECT * FROM suppliers WHERE id=? AND branch_id=?',text(value),branch)
  ensure(item,'Supplier not found.',404)
  return item
}
function stockBalance(db:DatabaseSync,item:string) {
  return get(db,'SELECT COALESCE(SUM(quantity),0) AS balance FROM stock_movements WHERE ingredient_id=?',item)!.balance as number
}
function move(db:DatabaseSync,branch:string,item:string,kind:string,amount:number,reason:string,actor:string,reference:string) {
  if(amount!==0)run(db,'INSERT INTO stock_movements VALUES(?,?,?,?,?,?,?,?,?)',id(),branch,item,kind,amount,reason,actor,reference,now())
}
export function inventoryData(db:DatabaseSync,branch:string) {
  return {
    items:all(db,`SELECT i.*,COALESCE(SUM(m.quantity),0) quantity FROM ingredients i LEFT JOIN stock_movements m ON m.ingredient_id=i.id
      WHERE i.branch_id=? GROUP BY i.id ORDER BY i.active DESC,i.name`,branch),
    suppliers:all(db,'SELECT * FROM suppliers WHERE branch_id=? ORDER BY active DESC,name',branch),
    recipes:all(db,`SELECT r.*,m.en menu_name,i.name ingredient,i.unit FROM recipes r JOIN menu_items m ON m.id=r.menu_id
      JOIN ingredients i ON i.id=r.ingredient_id WHERE m.branch_id=? ORDER BY m.en,i.name`,branch),
    purchases:all(db,`SELECT p.*,s.name supplier FROM purchase_orders p JOIN suppliers s ON s.id=p.supplier_id
      WHERE p.branch_id=? ORDER BY p.created DESC LIMIT 50`,branch).map(p=>({...p,lines:all(db,`SELECT l.*,i.name ingredient,i.unit FROM purchase_lines l
      JOIN ingredients i ON i.id=l.ingredient_id WHERE l.purchase_id=? ORDER BY i.name`,p.id)})),
    movements:all(db,`SELECT m.*,i.name ingredient,i.unit FROM stock_movements m JOIN ingredients i ON i.id=m.ingredient_id
      WHERE m.branch_id=? ORDER BY m.created DESC LIMIT 75`,branch)
  }
}
export function consumeRecipes(db:DatabaseSync,branch:string,check:string,actor:string) {
  const lines=all(db,`SELECT l.item_id,l.quantity,l.recipe_snapshot FROM order_lines l
    JOIN orders o ON o.id=l.order_id WHERE o.check_id=? AND l.voided IS NULL`,check)
  const ingredients=new Map<string,number>()
  for(const line of lines) {
    const recipe:Row[]=line.recipe_snapshot===null
      ? all(db,'SELECT ingredient_id,quantity FROM recipes WHERE menu_id=?',line.item_id)
      : JSON.parse(line.recipe_snapshot)
    for(const item of recipe) ingredients.set(item.ingredient_id,(ingredients.get(item.ingredient_id)??0)+item.quantity*line.quantity)
  }
  for(const [ingredient,amount] of ingredients) move(db,branch,ingredient,'sale',-amount,'Closed check',actor,check)
}
export function inventoryAction(db:DatabaseSync,actor:Actor,data:Row) {
  ensure(inventoryRoles.includes(actor.role),'Inventory access is required.',403)
  const {branch}=actor
  const action=data.action
  let target=text(data.id)
  if(action==='stockItemSave') {
    const name=text(data.name)
    const unit=text(data.unit,15)
    ensure(name&&unit,'Enter an ingredient name and unit.',400)
    const minimum=integer(data.minimum,0,maxStock)
    ensure(!get(db,'SELECT id FROM ingredients WHERE name=? COLLATE NOCASE AND branch_id=? AND id<>?',name,branch,target),'An ingredient already uses that name.')
    if(target) {
      ingredient(db,branch,target)
      const previous=ingredient(db,branch,target)
      ensure(previous.unit===unit||!get(db,'SELECT id FROM stock_movements WHERE ingredient_id=? LIMIT 1',target),'The unit cannot change after stock movements are recorded.')
      run(db,'UPDATE ingredients SET name=?,unit=?,minimum=? WHERE id=?',name,unit,minimum,target)
    } else {
      target=id()
      run(db,'INSERT INTO ingredients(id,branch_id,name,unit,minimum) VALUES(?,?,?,?,?)',target,branch,name,unit,minimum)
    }
  } else if(action==='stockItemArchive') {
    const item=ingredient(db,branch,target)
    if(item.active) ensure(!get(db,'SELECT 1 FROM recipes WHERE ingredient_id=? LIMIT 1',target),'Remove this ingredient from active recipes before archiving.')
    run(db,'UPDATE ingredients SET active=? WHERE id=?',item.active?0:1,target)
  } else if(action==='stockMove') {
    const item=ingredient(db,branch,data.ingredient)
    ensure(item.active,'Restore the ingredient before recording a movement.')
    const kind=text(data.kind)
    ensure(kind==='count'||kind==='waste','Choose stock count or waste.',400)
    const reason=text(data.reason)
    ensure(reason,'Enter a movement reason.',400)
    const qty=integer(data.quantity,kind==='count'?0:1,maxStock)
    const current=stockBalance(db,item.id)
    if(kind==='waste')ensure(qty<=current,'Waste exceeds the current stock balance.')
    target=id()
    move(db,branch,item.id,kind,kind==='count'?qty-current:-qty,reason,actor.id,target)
  } else if(action==='stockSupplierSave') {
    const name=text(data.name)
    ensure(name,'Enter a supplier name.',400)
    if(target) {
      supplier(db,branch,target)
      run(db,'UPDATE suppliers SET name=?,contact=? WHERE id=?',name,text(data.contact),target)
    } else {
      target=id()
      run(db,'INSERT INTO suppliers(id,branch_id,name,contact) VALUES(?,?,?,?)',target,branch,name,text(data.contact))
    }
  } else if(action==='stockSupplierArchive') {
    const item=supplier(db,branch,target)
    if(item.active)ensure(!get(db,"SELECT id FROM purchase_orders WHERE supplier_id=? AND status IN ('draft','ordered') LIMIT 1",target),'Complete or cancel the supplier’s open purchases first.')
    run(db,'UPDATE suppliers SET active=? WHERE id=?',item.active?0:1,target)
  } else if(action==='stockRecipeSave'||action==='stockRecipeRemove') {
    target=text(data.menu)
    ensure(get(db,'SELECT id FROM menu_items WHERE id=? AND branch_id=?',target,branch),'Menu item not found.',404)
    const item=ingredient(db,branch,data.ingredient)
    if(action==='stockRecipeRemove')run(db,'DELETE FROM recipes WHERE menu_id=? AND ingredient_id=?',target,item.id)
    else {
      ensure(item.active,'Use an active ingredient.')
      run(db,`INSERT INTO recipes VALUES(?,?,?) ON CONFLICT(menu_id,ingredient_id) DO UPDATE SET quantity=excluded.quantity`,
        target,item.id,integer(data.quantity,1,maxStock))
    }
  } else if(action==='stockPurchaseSave') {
    const vendor=supplier(db,branch,data.supplier)
    ensure(vendor.active,'Choose an active supplier.')
    ensure(Array.isArray(data.lines)&&data.lines.length&&data.lines.length<=30,'Add at least one purchase line.',400)
    if(target) {
      ensure(get(db,"SELECT id FROM purchase_orders WHERE id=? AND branch_id=? AND status='draft'",target,branch),'Only a draft purchase can be edited.')
      run(db,'UPDATE purchase_orders SET supplier_id=?,reference=? WHERE id=?',vendor.id,text(data.reference),target)
      run(db,'DELETE FROM purchase_lines WHERE purchase_id=?',target)
    } else {
      target=id()
      run(db,"INSERT INTO purchase_orders VALUES(?,?,?,'draft',?,?)",target,branch,vendor.id,now(),text(data.reference))
    }
    const seen=new Set<string>()
    for(const line of data.lines){
      const item=ingredient(db,branch,line.ingredient)
      ensure(item.active&&!seen.has(item.id),'Use each active ingredient once per purchase.',400)
      seen.add(item.id)
      run(db,'INSERT INTO purchase_lines VALUES(?,?,?,?)',target,item.id,integer(line.quantity,1,maxStock),integer(line.cost,0,maxStock))
    }
  } else if(action==='stockPurchaseStatus') {
    const purchase=get(db,'SELECT * FROM purchase_orders WHERE id=? AND branch_id=?',target,branch)
    ensure(purchase,'Purchase not found.',404)
    const next=text(data.status)
    ensure(purchase.status==='draft'&&['ordered','cancelled'].includes(next)||purchase.status==='ordered'&&['received','cancelled'].includes(next),'This purchase has already moved to another status.')
    if(next==='received')for(const line of all(db,'SELECT * FROM purchase_lines WHERE purchase_id=?',target)) {
      move(db,branch,line.ingredient_id,'purchase',line.quantity,'Purchase received',actor.id,target)
    }
    run(db,'UPDATE purchase_orders SET status=? WHERE id=?',next,target)
  } else ensure(false,'Unknown inventory action.',400)
  audit(db,branch,actor.id,action,target)
  return {id:target}
}
