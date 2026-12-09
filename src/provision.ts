import { mkdirSync, readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { ensure, id, openDatabase, pin, transactional } from './store.ts'
import { audit, get, run } from './operations.ts'

const [command, ...args] = process.argv.slice(2)
const path=resolve(process.env.QR_DB??'data/qr-table.sqlite')
mkdirSync(dirname(path),{recursive:true})
const db=openDatabase(path,false)
try {
  if(command==='branch') {
    const [organizationId,organizationName,branchId,branchName,city='Lahore']=args
    ensure(/^[a-z0-9-]{1,40}$/.test(organizationId??'')&&/^[a-z0-9-]{1,40}$/.test(branchId??'')&&organizationName&&branchName,
      'Usage: node src/provision.ts branch ORGANIZATION_ID ORGANIZATION_NAME BRANCH_ID BRANCH_NAME [CITY]',400)
    ensure(!['saffron','second-org'].includes(organizationId),'Choose a non-demo organization ID.',400)
    transactional(db,()=>{
      run(db,'INSERT INTO organizations(id,name) VALUES(?,?) ON CONFLICT(id) DO NOTHING',organizationId,organizationName)
      run(db,'INSERT INTO branches(id,org_id,name,city,timezone) VALUES(?,?,?,?,?)',branchId,organizationId,branchName,city,'Asia/Karachi')
      for(const name of ['Hot kitchen','Beverage bar']) run(db,'INSERT INTO stations(id,branch_id,name) VALUES(?,?,?)',id(),branchId,name)
      audit(db,branchId,'operator','branch_provisioned',branchId)
    })
    console.log('Branch provisioned: '+branchId)
  } else if(command==='staff') {
    const [branch,role,username,name]=args
    ensure(branch&&['owner','manager','server','cashier','kitchen','finance','inventory','host','dispatcher'].includes(role)&&/^[\w.-]{3,80}$/.test(username??'')&&name,
      'Usage: node src/provision.ts staff BRANCH_ID ROLE USERNAME NAME. Pass the password through standard input.',400)
    ensure(get(db,'SELECT id FROM branches WHERE id=?',branch),'Branch not found.',404)
    const existing=get(db,'SELECT id FROM users WHERE username=?',username)
    const password=existing?'':readFileSync(0,'utf8').replace(/\r?\n$/,'')
    ensure(existing||password.length>=12,'Use a password of at least 12 characters.',400)
    transactional(db,()=>{
      const userId=existing?.id??id()
      if(!existing)run(db,'INSERT INTO users VALUES(?,?,?,?)',userId,username,name,pin(password))
      run(db,'INSERT INTO branch_access VALUES(?,?,?)',userId,branch,role)
      audit(db,branch,'operator','staff_provisioned',userId,{role})
    })
    console.log('Staff membership provisioned for '+branch)
  } else {
    console.log('Commands: branch or staff. See docs/deployment.md.')
  }
} catch(error) {
  console.error((error as Error).message)
  process.exitCode=1
} finally {db.close()}
