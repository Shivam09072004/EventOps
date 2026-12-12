import http from "node:http";
import { readFile, writeFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const root = path.dirname(fileURLToPath(import.meta.url));
const dataPath = path.join(root, "data.json");
const port = Number(process.env.PORT || 4173);
const seed = {
  events: [{
    id: "evt_northstar",
    name: "Northstar Product Launch",
    date: "2027-01-12",
    venue: "The Grand Hall",
    guests: 100,
    tasks: [
      ["Finalize keynote run of show","Program · Alex Morgan","2027-01-06","High",false],
      ["Confirm final guest count with venue","Guests · Alex Morgan","2027-01-08","High",false],
      ["Approve welcome signage proof","Signage · Paper & Pine","2027-01-07","Normal",false],
      ["Share dietary requirements with catering","Catering · Alex Morgan","2027-01-09","Normal",false],
      ["Test presentation and confidence monitor","Production · Soundform AV","2027-01-10","Normal",false],
      ["Prepare check-in list and name badges","Guest experience · Alex Morgan","2027-01-11","Normal",false],
      ["Confirm floral delivery window","Florals · Fieldwork Studio","2027-01-10","Normal",false],
      ["Send final briefing to event team","Team · Alex Morgan","2027-01-11","Normal",true],
      ["Sign off venue floor plan","Venue · The Grand Hall","2027-01-03","Normal",true],
      ["Book photographer","Photo · Lumen House","2027-01-02","Normal",true]
    ].map(([name,detail,due,priority,done])=>({id:randomUUID(),name,detail,due,priority,done}))
  }]
};

async function loadData(){
  try{return JSON.parse(await readFile(dataPath,"utf8"))}
  catch(e){if(e.code!=="ENOENT")throw e;await saveData(seed);return structuredClone(seed)}
}
async function saveData(data){
  const temp=dataPath+".tmp";
  await writeFile(temp,JSON.stringify(data,null,2),"utf8");
  await rename(temp,dataPath);
}
function send(res,status,body,type="application/json; charset=utf-8"){
  res.writeHead(status,{"content-type":type,"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,PATCH,OPTIONS","access-control-allow-headers":"content-type,accept,mcp-protocol-version"});
  res.end(type.startsWith("application/json")?JSON.stringify(body):body);
}
async function body(req){
  let raw="";for await(const chunk of req)raw+=chunk;
  if(raw.length>1_000_000)throw new Error("Request is too large");
  return raw?JSON.parse(raw):{};
}
const tools=[
  {name:"list_events",description:"List the events in EventOps.",inputSchema:{type:"object",properties:{},additionalProperties:false}},
  {name:"create_event",description:"Create an event workspace with its date, venue, guest count, and an optional starter plan.",inputSchema:{type:"object",properties:{event_name:{type:"string",minLength:1},event_date:{type:"string",description:"ISO date, YYYY-MM-DD"},venue:{type:"string"},expected_guests:{type:"integer",minimum:1},tasks:{type:"array",items:{type:"object",properties:{title:{type:"string"},due_date:{type:"string"},priority:{type:"string",enum:["Normal","High"]}},required:["title"],additionalProperties:false}}},required:["event_name"],additionalProperties:false}},
  {name:"list_tasks",description:"List planning tasks, optionally for one event.",inputSchema:{type:"object",properties:{event_id:{type:"string"}},additionalProperties:false}},
  {name:"create_task",description:"Add an editable planning task to an event.",inputSchema:{type:"object",properties:{event_id:{type:"string"},title:{type:"string",minLength:1},due_date:{type:"string"},priority:{type:"string",enum:["Normal","High"]},owner:{type:"string"}},required:["title"],additionalProperties:false}},
  {name:"update_task",description:"Edit a task's title, due date, priority, or completion status.",inputSchema:{type:"object",properties:{task_id:{type:"string"},title:{type:"string"},due_date:{type:"string"},priority:{type:"string",enum:["Normal","High"]},completed:{type:"boolean"}},required:["task_id"],additionalProperties:false}}
];
async function callTool(name,args={}){
  const db=await loadData();
  if(name==="list_events")return db.events.map(({tasks,...event})=>({...event,task_count:tasks.length,completed:tasks.filter(t=>t.done).length}));
  if(name==="create_event"){
    const event={id:"evt_"+randomUUID(),name:String(args.event_name).trim(),date:args.event_date||"",venue:args.venue||"",guests:Number(args.expected_guests)||0,tasks:[]};
    if(!event.name)throw new Error("event_name is required");
    for(const t of args.tasks||[])event.tasks.push({id:randomUUID(),name:String(t.title||"").trim(),detail:"Planning · Alex Morgan",due:t.due_date||"",priority:t.priority||"Normal",done:false});
    db.events.unshift(event);await saveData(db);return event;
  }
  if(name==="list_tasks"){
    const events=args.event_id?db.events.filter(e=>e.id===args.event_id):db.events;
    return events.flatMap(e=>e.tasks.map(t=>({...t,event_id:e.id,event_name:e.name})));
  }
  if(name==="create_task"){
    const event=db.events.find(e=>e.id===(args.event_id||db.events[0]?.id));
    if(!event)throw new Error("Event not found. Create an event first.");
    const title=String(args.title||"").trim();if(!title)throw new Error("title is required");
    const task={id:randomUUID(),name:title,detail:(args.owner||"Planning · Alex Morgan"),due:args.due_date||"",priority:args.priority||"Normal",done:false};
    event.tasks.push(task);await saveData(db);return {...task,event_id:event.id,event_name:event.name};
  }
  if(name==="update_task"){
    for(const event of db.events){const task=event.tasks.find(t=>t.id===args.task_id);if(task){if(args.title!==undefined)task.name=String(args.title).trim();if(args.due_date!==undefined)task.due=args.due_date;if(args.priority!==undefined)task.priority=args.priority;if(args.completed!==undefined)task.done=Boolean(args.completed);await saveData(db);return {...task,event_id:event.id,event_name:event.name}}}
    throw new Error("Task not found");
  }
  throw new Error("Unknown tool: "+name);
}
async function handleMcp(req,res){
  let request;try{request=await body(req)}catch(e){return send(res,400,{error:e.message})}
  const id=request.id??null,method=request.method;
  if(method==="notifications/initialized"||method==="notifications/cancelled"){res.writeHead(202,{"access-control-allow-origin":"*"});return res.end()}
  if(method==="initialize")return send(res,200,{jsonrpc:"2.0",id,result:{protocolVersion:"2025-03-26",capabilities:{tools:{}},serverInfo:{name:"eventops",version:"1.0.0"}}});
  if(method==="ping")return send(res,200,{jsonrpc:"2.0",id,result:{}});
  if(method==="tools/list")return send(res,200,{jsonrpc:"2.0",id,result:{tools}});
  if(method==="tools/call"){
    try{const value=await callTool(request.params?.name,request.params?.arguments||{});return send(res,200,{jsonrpc:"2.0",id,result:{content:[{type:"text",text:JSON.stringify(value)}],structuredContent:{result:value}}})}
    catch(e){return send(res,200,{jsonrpc:"2.0",id,result:{content:[{type:"text",text:e.message}],isError:true}})}
  }
  return send(res,200,{jsonrpc:"2.0",id,error:{code:-32601,message:"Method not found"}});
}
const server=http.createServer(async(req,res)=>{
  if(req.method==="OPTIONS"){res.writeHead(204,{"access-control-allow-origin":"*","access-control-allow-methods":"GET,POST,PATCH,OPTIONS","access-control-allow-headers":"content-type,accept,mcp-protocol-version","access-control-allow-private-network":"true"});return res.end()}
  const url=new URL(req.url,"http://localhost");
  try{
    if(url.pathname==="/mcp"&&req.method==="POST")return await handleMcp(req,res);
    if(url.pathname==="/api/state"&&req.method==="GET")return send(res,200,await loadData());
    if(url.pathname==="/api/events"&&req.method==="POST"){
      const a=await body(req),event=await callTool("create_event",{event_name:a.name,event_date:a.date,venue:a.venue,expected_guests:a.guests});
      return send(res,201,event)
    }
    if(url.pathname==="/api/tasks"&&req.method==="POST"){
      const a=await body(req),task=await callTool("create_task",{event_id:a.event_id,title:a.name,due_date:a.due,priority:a.priority,owner:a.owner});
      return send(res,201,task)
    }
    const match=url.pathname.match(/^\/api\/tasks\/([^/]+)$/);
    if(match&&req.method==="PATCH"){
      const a=await body(req),task=await callTool("update_task",{task_id:decodeURIComponent(match[1]),...a});
      return send(res,200,task)
    }
    if(req.method==="GET"&&url.pathname==="/")return send(res,200,await readFile(path.join(root,"index.html"),"utf8"),"text/html; charset=utf-8");
    if(req.method==="GET"&&url.pathname==="/app.js")return send(res,200,await readFile(path.join(root,"app.js"),"utf8"),"text/javascript; charset=utf-8");
    return send(res,404,{error:"Not found"});
  }catch(e){return send(res,400,{error:e.message||"Request failed"})}
});
server.listen(port,"127.0.0.1",()=>console.log("EventOps running at http://127.0.0.1:"+port));
