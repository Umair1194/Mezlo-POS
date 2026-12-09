import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { openDatabase } from './store.ts'
import { closeStreams, handle } from './http.ts'

const demo = process.env.QR_DEMO !== '0'
const host = process.env.HOST ?? '127.0.0.1'
const port = Number(process.env.PORT ?? 4545)
const path = resolve(process.env.QR_DB ?? 'data/qr-table.sqlite')
const origin = process.env.QR_ORIGIN?.replace(/\/$/,'')
mkdirSync(dirname(path), {recursive:true})
const db = openDatabase(path,demo)
const server = createServer((req,res)=>void handle(req,res,db,{demo,origin}))
server.listen(port,host,()=>console.log('QR Table running at http://'+host+':'+port+(demo?' (demo)':'')))
for(const signal of ['SIGINT','SIGTERM']) process.on(signal,()=>{
  closeStreams()
  server.close(()=>{db.close();process.exit(0)})
})
