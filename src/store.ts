import { DatabaseSync } from 'node:sqlite'
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

export const id = () => randomUUID()
export const token = () => randomBytes(24).toString('base64url')
export const hash = (value: string) => createHash('sha256').update(value).digest('hex')
export const now = () => Date.now()

export class Problem extends Error {
  status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
export function ensure(value: unknown, message: string, status = 409): asserts value {
  if (!value) throw new Problem(status, message)
}

export function pin(password: string, salt = token()) {
  return salt + ':' + scryptSync(password, salt, 64).toString('hex')
}
export function verifyPassword(password: string, stored: string) {
  const [salt] = stored.split(':')
  return timingSafeEqual(Buffer.from(pin(password, salt)), Buffer.from(stored))
}

export function openDatabase(path: string, demo: boolean) {
  const migration = (name: string) => readFileSync(process.env.VERCEL
    ? resolve(process.cwd(), 'migrations', name)
    : new URL('../migrations/'+name, import.meta.url), 'utf8')
  const db = new DatabaseSync(path)
  db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;')
  db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY)')
  transactional(db, () => {
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=1').get()) {
      db.exec(migration('001_init.sql'))
      db.exec('INSERT INTO schema_migrations VALUES (1)')
    }
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=2').get()) {
      db.exec(migration('002_equal_shares.sql'))
      db.exec('INSERT INTO schema_migrations VALUES (2)')
    }
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=3').get()) {
      db.exec(migration('003_operations.sql'))
      db.exec('INSERT INTO schema_migrations VALUES (3)')
    }
    if (!db.prepare('SELECT 1 FROM schema_migrations WHERE version=4').get()) {
      db.exec(migration('004_channel_metadata.sql'))
      db.exec('INSERT INTO schema_migrations VALUES (4)')
    }
  })
  if (demo) transactional(db, () => {
    if (!db.prepare('SELECT 1 FROM organizations LIMIT 1').get()) seed(db)
    seedOperations(db)
  })
  else if (db.prepare("SELECT 1 FROM organizations WHERE id='saffron' OR id='second-org'").get()) {
    db.close()
    throw new Error('Start private staging with a fresh database. Demo accounts cannot be loaded with QR_DEMO=0.')
  }
  return db
}
export function transactional<T>(db: DatabaseSync, operation: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

export function businessDate(time = now()) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Karachi' }).format(time)
}

function seed(db: DatabaseSync) {
  db.exec(`
    INSERT INTO organizations(id,name) VALUES('saffron','Saffron House'),('second-org','Juniper Café');
    INSERT INTO branches(id,org_id,name,city,timezone) VALUES
      ('gulberg','saffron','Gulberg, Lahore','Lahore','Asia/Karachi'),
      ('juniper','second-org','Juniper Café','Lahore','Asia/Karachi');
    INSERT INTO stations(id,branch_id,name) VALUES ('hot','gulberg','Hot kitchen'),('bar','gulberg','Beverage bar'),('cold','gulberg','Cold kitchen');
    INSERT INTO tax_profiles VALUES ('demo-tax','gulberg','Illustrative pilot rate','2020-01-01','all','all',800);
  `)
  for (const [role, name] of [['manager','Ayesha Khan'],['server','Hassan Ali'],['cashier','Zara Malik'],['kitchen','Bilal Ahmed'],['other','Juniper Manager']]) {
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run(role, role, name, pin('table24'))
    db.prepare('INSERT INTO branch_access VALUES(?,?,?)').run(role, role === 'other' ? 'juniper' : 'gulberg', role === 'other' ? 'manager' : role)
  }
  for (let i = 1; i <= 12; i++) {
    const label = String(i).padStart(2,'0')
    db.prepare('INSERT INTO dining_tables(id,branch_id,label,zone,seats,qr) VALUES(?,?,?,?,?,?)').run('t'+label,'gulberg',label,i<=8?'Main floor':'Courtyard',i%4===1?2:i%4===0?6:4,token())
  }
  const menu = [
    ['karahi','hot','Mains','Chicken Karahi','چکن کڑاہی','Tomato, ginger, green chilli and fresh coriander.',169000,[]],
    ['tikka','hot','Mains','Chicken Tikka','چکن تکہ','Charcoal-grilled chicken in a spiced yoghurt marinade.',95000,[]],
    ['daal','hot','Mains','Daal Makhni','دال مکھنی','Slow-cooked black lentils with butter and cream.',68000,[]],
    ['naan','hot','Sides','Butter Naan','بٹر نان','Tandoor-baked bread brushed with butter.',18000,[]],
    ['raita','cold','Sides','Mint Raita','پودینے کا رائتہ','Cool yoghurt with mint and roasted cumin.',19000,[]],
    ['soda','bar','Drinks','Mint Margarita','منٹ مارگریٹا','Fresh lime, mint and sparkling water.',39000,[{id:'ice',en:'Ice',ur:'برف',required:true,options:[{id:'regular',en:'Regular ice',ur:'عام برف',delta:0},{id:'none',en:'No ice',ur:'بغیر برف',delta:0}]}]],
    ['chai','bar','Drinks','Doodh Patti','دودھ پتی','Strong tea brewed slowly with milk.',28000,[]],
    ['kheer','cold','Desserts','Pistachio Kheer','پستہ کھیر','Rice pudding finished with pistachios.',42000,[]],
  ] as const
  const add = db.prepare('INSERT INTO menu_items(id,branch_id,station_id,category,en,ur,description,price,modifiers) VALUES(?,?,?,?,?,?,?,?,?)')
  for (const [key,station,category,en,ur,description,price,modifiers] of menu) {
    add.run(key,'gulberg',station,category,en,ur,description,price,JSON.stringify(modifiers))
  }
  const time = now()
  db.prepare('INSERT INTO shifts(id,branch_id,opened,opening_cash) VALUES(?,?,?,?)').run('seed-shift','gulberg',time-3600000,1000000)
  const demoChecks = [
    ['02',2,34,'waiting',['tikka','naan']],
    ['04',4,24,'preparing',['karahi','naan','soda']],
    ['06',3,46,'served',['karahi','raita','chai']],
    ['07',2,12,'waiting',['daal','naan']],
    ['08',4,30,'ready',['tikka','soda']],
  ] as const
  for (const [table,covers,age,status,keys] of demoChecks) {
    const check = 'sample-'+table
    const order = 'order-'+table
    const at = time-age*60000
    db.prepare('INSERT INTO checks(id,branch_id,table_id,shift_id,kind,opened,covers,code,rate) VALUES(?,?,?,?,?,?,?,?,?)').run(check,'gulberg','t'+table,'seed-shift','dine-in',at,covers,'1234',800)
    db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(order,check,'gulberg','staff',at)
    const stations = new Set<string>()
    for (const key of keys) {
      const row = db.prepare('SELECT * FROM menu_items WHERE id=?').get(key)!
      db.prepare('INSERT INTO order_lines(id,order_id,station_id,item_id,label,quantity,unit,note,modifiers,voided) VALUES(?,?,?,?,?,?,?,?,?,NULL)').run(id(),order,row.station_id,row.id,row.en,key==='naan'?2:1,row.price,'','[]')
      stations.add(String(row.station_id))
    }
    for (const station of stations) db.prepare('INSERT INTO tickets VALUES(?,?,?,?,?)').run(id(),order,station,status,at)
  }
  for (const [i,amount,base] of [[1,216000,200000],[2,324000,300000],[3,432000,400000]]) {
    const check = 'closed-'+i
    db.prepare(`INSERT INTO checks(id,branch_id,shift_id,kind,status,opened,closed,covers,code,rate) VALUES(?,?,?,'takeaway','closed',?,?,1,'-',800)`).run(check,'gulberg','seed-shift',time-3000000,time-2000000)
    db.prepare('INSERT INTO orders VALUES(?,?,?,?,?)').run(check,check,'gulberg','staff',time-3000000)
    db.prepare("INSERT INTO order_lines(id,order_id,station_id,item_id,label,quantity,unit,note,modifiers,voided) VALUES(?,?, 'hot','karahi','Seeded takeaway sale',1,?,'','[]',NULL)").run(id(),check,base)
    db.prepare(`INSERT INTO payments(id,check_id,shift_id,amount,method,status,created,confirmed) VALUES(?,?,?,?,?,'confirmed',?,?)`).run(id(),check,'seed-shift',amount,i===2?'terminal':'cash',time-2000000,time-2000000)
  }
}

function seedOperations(db: DatabaseSync) {
  if (!db.prepare("SELECT 1 FROM branches WHERE id='gulberg' AND org_id='saffron'").get()) return
  if (db.prepare("SELECT 1 FROM users WHERE id='demo-platform'").get()) return
  for (const [role, name] of [
    ['owner','Samina Malik'],['finance','Sara Ahmed'],['inventory','Omar Khan'],
    ['host','Nida Ali'],['dispatcher','Hamza Shah'],['platform','Mezlo Support']
  ]) {
    db.prepare('INSERT INTO users VALUES(?,?,?,?)').run('demo-'+role,role,name,pin('table24'))
    db.prepare('INSERT INTO branch_access VALUES(?,?,?)').run('demo-'+role,'gulberg',role)
  }
  db.exec(`
    INSERT INTO branches(id,org_id,name,city,timezone) VALUES ('dha-demo','saffron','DHA, Lahore','Lahore','Asia/Karachi');
    INSERT INTO branch_access VALUES ('demo-owner','dha-demo','owner');
    INSERT INTO stations(id,branch_id,name) VALUES ('dha-hot','dha-demo','Hot kitchen');
    INSERT INTO ingredients VALUES ('flour','gulberg','Wheat flour','kg',2000,1),('chicken','gulberg','Chicken','kg',3000,1),('mint','gulberg','Mint','kg',200,1);
    INSERT INTO suppliers VALUES('demo-supplier','gulberg','Liberty Produce','','1');
    INSERT INTO recipes VALUES ('naan','flour',125),('karahi','chicken',600),('soda','mint',10);
    UPDATE branches SET channels='{"pickup":true,"delivery":true,"kiosk":true}',delivery_fee=15000 WHERE id='gulberg';
  `)
  db.prepare('INSERT INTO dining_tables(id,branch_id,label,zone,seats,qr) VALUES(?,?,?,?,?,?)').run('dha-table','dha-demo','01','Main floor',4,token())
  for (const [item,amount] of [['flour',12000],['chicken',19000],['mint',2000]] as const){
    db.prepare("INSERT INTO stock_movements VALUES(?,?,?,'count',?,'Opening demo stock','system','seed',?)").run(id(),'gulberg',item,amount,now())
  }
}
