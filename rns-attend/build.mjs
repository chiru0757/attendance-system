import fs from 'node:fs'
const ownerBuild=fs.existsSync(".openai/hosting.json")
const read=p=>fs.readFileSync(p,'utf8')
fs.mkdirSync('dist/server',{recursive:true})
if(ownerBuild){
  fs.mkdirSync('dist/.openai',{recursive:true})
  fs.copyFileSync('.openai/hosting.json','dist/.openai/hosting.json')
}
const html=read("index.html").replace("/*EXTRAS*/",()=>read("qr.js")+"\n"+read("features.js")+"\n"+read("college.js")+"\n"+read("upgrade.js")).replace("</style>",()=>read("design.css")+"</style>")
new Function(html.split('<script>')[1].split('</script>')[0])
const crest=read('crest.b64').replace(/\s/g,'')
fs.writeFileSync('dist/server/index.js','const crest='+JSON.stringify(crest)+',html='+JSON.stringify(html)+',sw='+JSON.stringify(read('sw.js'))+';\n'+read('server.mjs'))
