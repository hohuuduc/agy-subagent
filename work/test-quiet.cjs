const {Readable}=require('stream'),{EventEmitter}=require('events'),assert=require('assert');
const p=require('path').resolve('outputs/AgyLive/plugins/agy-live/skills/agy-live');
process.env.LOCALAPPDATA=require('path').resolve('work');
const events=[];
require(p+'/panel.cjs').begin=()=>kind=>events.push(kind);
require('child_process').spawn=()=>{
 const c=new EventEmitter();
 c.stderr=Readable.from(['diagnostics']);
 c.stdout=Readable.from([{event:'init',conversation_id:'private'},{step_update:{step_type:'tool',state:'ACTIVE',tool_name:'read_file'}},{step_update:{step_type:'agent_response',text_delta:'partial'}},{result:{response:'OK',status:'SUCCESS'}}].map(x=>JSON.stringify(x)+'\n'));
 c.stdout.on('end',()=>setImmediate(()=>{c.emit('close',0);assert(events.includes('tool')&&events.includes('done'))}));
 return c;
};
process.argv.push('sample input');
require(p+'/live.cjs');
