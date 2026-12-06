chrome.tabs.query({active:true,currentWindow:true},([tab])=>{
const url=new URL(tab.url)
if(!/^https?:$/.test(url.protocol))return
document.querySelector("p").textContent=url.hostname
document.querySelector("button").onclick=()=>{
const a=document.createElement("a")
a.href=URL.createObjectURL(new Blob(["name,company,notes\n"+[url.hostname,url.hostname,url.origin].join(",")]))
a.download="relay.csv";a.click()
}
})
