// Launch blocker (owner, 15 Dec): the last resort when the app can't even start (a script error before it runs, say).
// Plain inline script in the root layout, independent of the app bundle. If a workspace page still shows its loading
// placeholder after 15 seconds and the app hasn't marked the workspace ready or failed (src/components/layout/
// ClientOnly.tsx), it offers the same exact download as the recovery screen (src/store/workspaceLoad.ts
// savedDataExport) and a reload. It reads storage only when asked, and writes nothing.
export const LOAD_FALLBACK_DELAY_MS = 15_000;

export const LOAD_FALLBACK_SCRIPT = `(function(){
function el(t,s,x){var e=document.createElement(t);if(s)e.setAttribute("style",s);if(x)e.textContent=x;return e;}
function run(){try{
var d=document.documentElement;
if(d.getAttribute("data-workspace"))return;
if(!document.querySelector("[data-workspace-loading]"))return;
if(document.getElementById("stratovell-load-fallback"))return;
var box=el("div","position:fixed;left:16px;right:16px;bottom:16px;max-width:560px;margin:0 auto;z-index:2147483647;background:#fff;color:#1f2937;border:1px solid #d97706;border-radius:8px;padding:16px;font:14px/1.5 system-ui,sans-serif;box-shadow:0 4px 16px rgba(0,0,0,.15)");
box.id="stratovell-load-fallback";box.setAttribute("role","alert");
box.appendChild(el("p","margin:0 0 6px;font-weight:600","Your workspace is taking too long to open"));
box.appendChild(el("p","margin:0 0 12px","Nothing has been changed or deleted. You can download an exact copy of the Stratovell data this browser holds, as a file on this computer (nothing is sent anywhere), or reload the page."));
var msg=el("p","margin:8px 0 0;color:#b91c1c");
var bs="height:36px;padding:0 16px;border-radius:6px;font:inherit;cursor:pointer;margin:0 8px 0 0;";
var b1=el("button",bs+"background:#1e3a5f;color:#fff;border:0","Download saved data");b1.type="button";
b1.onclick=function(){try{
var s=window.localStorage,items={};
for(var i=0;i<s.length;i++){var k=s.key(i);if(k!=null&&(k.indexOf("atlas-proposal-engine")===0||k.indexOf("stratovell")===0)){var v=s.getItem(k);if(v!=null)items[k]=v;}}
var now=new Date();
var text=JSON.stringify({format:"stratovell-saved-browser-data",exportedAt:now.toISOString(),items:items},null,2);
var url=URL.createObjectURL(new Blob([text],{type:"application/json"}));
var a=document.createElement("a");a.href=url;a.download="stratovell-saved-data-"+now.toISOString().slice(0,10)+".json";
document.body.appendChild(a);a.click();a.remove();setTimeout(function(){URL.revokeObjectURL(url);},10000);msg.textContent="";
}catch(e){msg.textContent="This browser didn't let Stratovell read its saved data.";}};
var b2=el("button",bs+"background:#fff;color:#1f2937;border:1px solid #d1d5db","Reload");b2.type="button";
b2.onclick=function(){window.location.reload();};
box.appendChild(b1);box.appendChild(b2);box.appendChild(msg);
document.body.appendChild(box);
}catch(e){}}
setTimeout(run,${LOAD_FALLBACK_DELAY_MS});
})();`;
