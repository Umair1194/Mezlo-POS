import type { IncomingMessage, ServerResponse } from 'node:http'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { BlobPreconditionFailedError, get, put } from '@vercel/blob'
import { handle } from '../src/http.ts'
import { openDatabase, Problem } from '../src/store.ts'

const demoFile = 'mezlo-pos/demo-v1.sqlite'
const maxSnapshotSize = 12 * 1024 * 1024
const hosted = {demo:true,hosted:true}
const storageConfigured = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN || process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN)

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url || '/', 'https://demo.invalid')
  const route = url.searchParams.has('__route') ? '/' + url.searchParams.get('__route')!.replace(/^\/+/, '') : url.pathname
  const dynamic = route.startsWith('/api/') && route !== '/api/index'
  if (!dynamic || !storageConfigured()) return handle(req,res,null,hosted)

  const directory = await mkdtemp(join(tmpdir(),'mezlo-pos-'))
  const file = join(directory,'db.sqlite')
  let db: ReturnType<typeof openDatabase> | undefined
  try {
    const previous = await get(demoFile,{access:'private',useCache:false})
    if (previous?.statusCode===200) {
      if (previous.blob.size!==null && previous.blob.size>maxSnapshotSize) throw Error('Demo snapshot exceeds its size limit.')
      await writeFile(file,Buffer.from(await new Response(previous.stream).arrayBuffer()))
    }
    db = openDatabase(file,true)
    const persist = async () => {
      db!.exec('PRAGMA wal_checkpoint(TRUNCATE)')
      const content = await readFile(file)
      if(content.length>maxSnapshotSize) throw new Problem(503,'Demo storage has reached its capacity.')
      try {
        await put(demoFile,content,{
          access:'private',
          contentType:'application/vnd.sqlite3',
          addRandomSuffix:false,
          allowOverwrite:Boolean(previous),
          ...(previous ? {ifMatch:previous.blob.etag} : {})
        })
      } catch (error) {
        if (error instanceof BlobPreconditionFailedError || !previous && error instanceof Error && /already exists/i.test(error.message)) {
          throw new Problem(503,'Another update was saved first. Please retry.')
        }
        console.error('Hosted demo snapshot could not be saved.', error instanceof Error ? error.name : 'Unknown error')
        throw new Problem(503,'The save could not be confirmed. Please retry the same action.')
      }
    }
    // Persist the seed on the first read so the printed QR tokens are stable.
    if (!previous && req.method!=='POST') {
      try {
        await persist()
      } catch (error) {
        if (!(error instanceof Problem)) throw error
        const created = await get(demoFile,{access:'private',useCache:false})
        if (created?.statusCode!==200) throw error
        db.close()
        db=undefined
        await rm(file,{force:true})
        await writeFile(file,Buffer.from(await new Response(created.stream).arrayBuffer()))
        db=openDatabase(file,true)
      }
    }
    await handle(req,res,db,{...hosted,persist})
  } catch(error) {
    console.error('Hosted demo storage request failed.', error instanceof Error ? error.name : 'Unknown error')
    if (!res.headersSent) {
      res.removeHeader('Set-Cookie')
      res.writeHead(503,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'})
    }
    if (!res.writableEnded) res.end(JSON.stringify({error:'Demo storage is temporarily unavailable.'}))
  } finally {
    db?.close()
    await rm(directory,{recursive:true,force:true})
  }
}
