import fs from 'node:fs'
const ownerBuild=process.argv.includes('--private-site')
const read=p=>fs.readFileSync(p,'utf8')
fs.mkdirSync('dist/server',{recursive:true})
if(ownerBuild){
  fs.mkdirSync('dist/.openai',{recursive:true})
  fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json')
}
const html=read('index.html')
new Function(html.split('<script>')[1].split('</script>')[0])
fs.writeFileSync('dist/server/index.js','const ownerBuild='+ownerBuild+',html='+JSON.stringify(html)+',sw='+JSON.stringify(read('sw.js'))+';\n'+read('server.mjs'))
