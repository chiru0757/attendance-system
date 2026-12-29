import {DatabaseSync} from 'node:sqlite'
import app from './dist/server/index.js'
const connection=new DatabaseSync(':memory:')
const DB={
  prepare(text){
    let statement=connection.prepare(text),args=[]
    return {bind(...a){args=a;return this},first(){return statement.get(...args)},all(){return {results:statement.all(...args)}},run(){return {meta:statement.run(...args)}}}
  },
  batch(commands){
    connection.exec('BEGIN')
    try{const result=commands.map(c=>c.run());connection.exec('COMMIT');return result}
    catch(e){connection.exec('ROLLBACK');throw e}
  }
}
import {createServer} from 'node:http'
// Disposable, in-memory localhost preview only.
const SETUP_KEY=process.env.SETUP_KEY||'local-preview'
const port=Number(process.argv.includes('--port')?process.argv[process.argv.indexOf('--port')+1]:process.env.PORT||4173)
createServer(async(req,res)=>{
  const chunks=[]
  for await(const chunk of req)chunks.push(chunk)
  let result=await app.fetch(new Request('http://localhost'+req.url,{method:req.method,headers:req.headers,body:chunks.length?Buffer.concat(chunks):undefined}),{DB,SETUP_KEY})
  res.writeHead(result.status,Object.fromEntries(result.headers))
  res.end(Buffer.from(await result.arrayBuffer()))
}).listen(port,'127.0.0.1')
