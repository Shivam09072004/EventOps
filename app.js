const $=s=>document.querySelector(s);let db,active,filter="all";
const now=new Date();
$("#currentDate").textContent=now.toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric"});
$("#greeting").textContent=(now.getHours()<12?"Good morning":now.getHours()<18?"Good afternoon":"Good evening")+", Alex";
$("#walkthroughDate").textContent=new Date(now.getFullYear(),now.getMonth(),now.getDate()+1).toLocaleDateString("en-US",{weekday:"long"})+", 10:30 AM";
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function api(url,method="GET",data){const r=await fetch(url,{method,headers:{"content-type":"application/json"},body:data?JSON.stringify(data):undefined});const x=await r.json();if(!r.ok)throw Error(x.error||"Request failed");return x}
function toast(s){let x=$("#toast");x.textContent=s;x.classList.add("show");clearTimeout(window.timer);window.timer=setTimeout(()=>x.classList.remove("show"),2200)}
function dateLabel(d){if(!d)return"Not set";let x=new Date(d+"T12:00:00");return x.toLocaleDateString("en-US",{month:"short",day:"2-digit"})}
function fullDateLabel(d){if(!d)return"Date to be confirmed";return new Date(d+"T12:00:00").toLocaleDateString("en-US",{weekday:"long",month:"long",day:"numeric",year:"numeric"})}
function render(){
 if(!active)return;
 const tasks=active.tasks||[],vis=tasks.filter(t=>filter==="all"||(filter==="done"?t.done:!t.done)),done=tasks.filter(t=>t.done).length;
 const guestDeadline=tasks.find(t=>t.name.toLowerCase().includes("final guest count"));
 if(guestDeadline)$("#guestCountDate").textContent=fullDateLabel(guestDeadline.due);
 $("#heroName").textContent=active.name;$("#progressText").textContent=done+" of "+tasks.length+" tasks complete";$("#progressbar").style.width=(tasks.length?done/tasks.length*100:0)+"%";$("#taskCount").textContent=tasks.length+" tasks";$("#statEvents").textContent=db.events.length;$("#eventCount").textContent=db.events.length;$("#statOpen").textContent=tasks.length-done;
 const meta=document.querySelector(".meta");meta.innerHTML='<span>▦ &nbsp;'+esc(dateLabel(active.date))+'</span><span>⌖ &nbsp;'+esc(active.venue||"Venue to be confirmed")+'</span><span>♙ &nbsp;'+(Number(active.guests)||0)+' guests</span>';
 $("#tasks").innerHTML=vis.length?vis.map(t=>'<div class="task '+(t.done?"done":"")+'"><button class="check '+(t.done?"done":"")+'" data-task="'+esc(t.id)+'" aria-label="Toggle task">'+(t.done?"✓":"")+'</button><div><div class="taskname">'+esc(t.name)+'</div><div class="tasksub">'+esc(t.detail||"Planning")+'</div></div><span class="due '+(!t.done&&t.priority==="High"?"soon":"")+'">'+esc(dateLabel(t.due))+'</span><span class="tag '+(t.done?"done":t.priority==="High"?"high":"normal")+'">'+(t.done?"Complete":esc(t.priority||"Normal"))+'</span><button class="more" aria-label="Task menu">···</button></div>').join(""):'<div class="empty">Nothing here for now. Add a task when you are ready.</div>';
 document.querySelectorAll("[data-task]").forEach(b=>b.onclick=async()=>{try{let t=active.tasks.find(x=>x.id===b.dataset.task);await api("/api/tasks/"+encodeURIComponent(t.id),"PATCH",{completed:!t.done});await refresh();toast(t.done?"Task reopened":"Task marked complete")}catch(e){toast(e.message)}});
}
async function refresh(selectId){db=await api("/api/state");active=db.events.find(e=>e.id===selectId)||db.events[0];render()}
document.querySelectorAll(".filter").forEach(b=>b.onclick=()=>{document.querySelector(".filter.on")?.classList.remove("on");b.classList.add("on");filter=b.dataset.filter;render()});
function open(id){$(id).classList.add("open")}function close(id){$(id).classList.remove("open")}
$("#newEvent").onclick=$("#sideNew").onclick=()=>open("#eventBack");$("#cancelEvent").onclick=()=>close("#eventBack");$("#eventBack").onclick=e=>{if(e.target.id==="eventBack")close("#eventBack")};
$("#eventForm").onsubmit=async e=>{e.preventDefault();try{let event=await api("/api/events","POST",{name:$("#eventName").value.trim(),date:$("#eventDate").value,venue:$("#venue").value.trim(),guests:Number($("#guests").value)||0});await refresh(event.id);close("#eventBack");e.target.reset();toast("Your event is ready to plan")}catch(err){toast(err.message)}};
$("#addTask").onclick=()=>open("#taskBack");$("#cancelTask").onclick=()=>close("#taskBack");$("#taskBack").onclick=e=>{if(e.target.id==="taskBack")close("#taskBack")};
$("#taskForm").onsubmit=async e=>{e.preventDefault();try{let due=$("#taskDate").value;await api("/api/tasks","POST",{event_id:active.id,name:$("#taskName").value.trim(),due,priority:$("#priority").value});await refresh(active.id);e.target.reset();close("#taskBack");toast("Task added to your plan")}catch(err){toast(err.message)}};
$("#search").onclick=()=>{let q=prompt("Search planning tasks");if(q){let found=active.tasks.find(t=>t.name.toLowerCase().includes(q.toLowerCase()));toast(found?"Found: "+found.name:"No matching task")}};
refresh().catch(e=>toast("Could not load EventOps: "+e.message));
