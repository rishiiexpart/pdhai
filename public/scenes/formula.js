const FUN={sin:Math.sin,cos:Math.cos,tan:Math.tan,sqrt:Math.sqrt,abs:Math.abs,ln:Math.log,log:Math.log10,exp:Math.exp};
const PREC={"+":1,"-":1,"*":2,"/":2,"u+":3,"u-":3,"^":4};
export function parseExpression(source, names=[]) {
 if(typeof source!=="string"||!source.trim()) throw Error("Empty expression");
 const allowed=new Set(names), tokens=[]; let i=0;
 while(i<source.length){const r=source.slice(i);if(/^\s+/.test(r)){i+=r.match(/^\s+/)[0].length;continue;}
  let m=r.match(/^(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i);if(m){tokens.push({type:"number",value:Number(m[0])});i+=m[0].length;continue;}
  m=r.match(/^[A-Za-z_][A-Za-z0-9_]*/);if(m){tokens.push({type:"name",value:m[0]});i+=m[0].length;continue;}
  if("+-*/^()".includes(source[i])){tokens.push({type:source[i],value:source[i]});i++;continue;}throw Error("Invalid character");
 }
 const out=[],stack=[];let need=true;
 for(let n=0;n<tokens.length;n++){const t=tokens[n];
  if(t.type==="number"){if(!need)throw Error("Missing operator");out.push(t);need=false;continue;}
  if(t.type==="name"){if(Object.hasOwn(FUN,t.value)){if(!need||tokens[n+1]?.type!=="(")throw Error("Function needs parentheses");stack.push({type:"fn",value:t.value});continue;}
   if(t.value!=="pi"&&t.value!=="e"&&!allowed.has(t.value))throw Error("Unknown name: "+t.value);if(!need)throw Error("Missing operator");out.push(t);need=false;continue;}
  if(t.type==="("){if(!need)throw Error("Missing operator");stack.push(t);need=true;continue;}
  if(t.type===")"){if(need)throw Error("Empty parentheses");while(stack.length&&stack.at(-1).type!=="(")out.push(stack.pop());if(!stack.length)throw Error("Mismatched parentheses");stack.pop();if(stack.at(-1)?.type==="fn")out.push(stack.pop());need=false;continue;}
  let op=t.value;if(need){if(op!=="+"&&op!=="-")throw Error("Missing operand");op=op==="+"?"u+":"u-";}
  const p=PREC[op];if(!need||op==="u+"||op==="u-"){while(stack.length&&stack.at(-1).type==="op"){const q=PREC[stack.at(-1).value];if(q>p||(q===p&&op!=="^"&&op!=="u-"&&op!=="u+"))out.push(stack.pop());else break;}}
  stack.push({type:"op",value:op});need=true;
 }
 if(need)throw Error("Expression ends with operator");while(stack.length){const t=stack.pop();if(t.type==="("||t.type==="fn")throw Error("Mismatched parentheses");out.push(t);}return out;
}
export function evaluateExpression(rpn, vars={}) {
 const s=[];for(const t of rpn){if(t.type==="number"){s.push(t.value);continue;}
  if(t.type==="name"){const v=t.value==="pi"?Math.PI:t.value==="e"?Math.E:vars[t.value];if(!Number.isFinite(v))throw Error("Missing value: "+t.value);s.push(v);continue;}
  if(t.type==="fn"){const a=s.pop();if(a===undefined)throw Error("Invalid function");s.push(FUN[t.value](a));continue;}
  const op=t.value;if(op==="u+"||op==="u-"){const a=s.pop();if(a===undefined)throw Error("Invalid unary operator");s.push(op==="u-"?-a:a);continue;}
  const b=s.pop(),a=s.pop();if(a===undefined||b===undefined)throw Error("Invalid operator");if(op==="/"&&b===0)throw Error("Division by zero");
  s.push(op==="+"?a+b:op==="-"?a-b:op==="*"?a*b:op==="/"?a/b:Math.pow(a,b));
 }if(s.length!==1||!Number.isFinite(s[0]))throw Error("Result is not finite");return s[0];
}
const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
const fmt=n=>Number.isFinite(n)?Number(n.toPrecision(5)).toString():"—";
export function mountFormula(root,spec){
 if(!spec||spec.type!=="formula"||!Array.isArray(spec.variables)||spec.variables.length<1||spec.variables.length>3)throw Error("Invalid formula spec");
 const names=spec.variables.map(v=>v.name),rpn=parseExpression(spec.output.expr,names);if(!names.includes(spec.graphVar))throw Error("Unknown graph variable");
 root.replaceChildren();const title=el("h2","scene-title",spec.title),insight=el("p","scene-insight",spec.insight),controls=el("div","variable-controls"),readout=el("strong","formula-readout"),canvas=el("canvas","formula-graph"),barTrack=el("div","output-track"),bar=el("div","output-bar"),task=el("p","scene-task","Try this: "+spec.tryThis);barTrack.append(bar);root.append(title,insight,controls,readout,canvas,barTrack,task);
 const values={},inputs=[];for(const v of spec.variables){const row=el("label","variable-row"),name=el("span","variable-label",v.label+(v.unit?" ("+v.unit+")":"")),out=el("output","variable-value"),input=el("input","variable-slider");input.type="range";input.min=v.min;input.max=v.max;input.step=v.step;input.value=v.value;input.setAttribute("aria-label",v.label);values[v.name]=Number(v.value);row.append(name,out,input);controls.append(row);inputs.push({v,out,input});input.addEventListener("input",()=>{values[v.name]=Number(input.value);update();});}
 function graph(value){const w=Math.max(280,Math.round(canvas.clientWidth||root.clientWidth||320)),h=190,dpr=Math.min(2,devicePixelRatio||1);canvas.width=w*dpr;canvas.height=h*dpr;const c=canvas.getContext("2d");if(!c)return;c.scale(dpr,dpr);const p={l:44,r:10,t:12,b:28},pw=w-p.l-p.r,ph=h-p.t-p.b,g=spec.variables.find(v=>v.name===spec.graphVar),samples=[];
  for(let i=0;i<=100;i++){const x=g.min+(g.max-g.min)*i/100;try{samples.push({x,y:evaluateExpression(rpn,{...values,[spec.graphVar]:x})});}catch{samples.push(null);}}
  const ok=samples.filter(Boolean),min=ok.length?Math.min(0,...ok.map(x=>x.y)):0,max=ok.length?Math.max(1,...ok.map(x=>x.y)):1,span=max-min||1,lo=min-span*.08,hi=max+span*.08,X=x=>p.l+(x-g.min)/(g.max-g.min||1)*pw,Y=y=>p.t+(hi-y)/(hi-lo)*ph;
  c.clearRect(0,0,w,h);c.font="11px system-ui";c.fillStyle=getComputedStyle(root).color||"#fff";c.strokeStyle="rgba(130,150,180,.25)";
  for(let j=0;j<=4;j++){const x=g.min+(g.max-g.min)*j/4;c.beginPath();c.moveTo(X(x),p.t);c.lineTo(X(x),p.t+ph);c.stroke();c.textAlign="center";c.fillText(fmt(x),X(x),h-8);const y=lo+(hi-lo)*j/4;c.beginPath();c.moveTo(p.l,Y(y));c.lineTo(w-p.r,Y(y));c.stroke();c.textAlign="right";c.fillText(fmt(y),p.l-6,Y(y)+4);}
  c.strokeStyle="#38bdf8";c.lineWidth=2.5;c.beginPath();let start=false;samples.forEach(q=>{if(!q){start=false;return;}if(!start){c.moveTo(X(q.x),Y(q.y));start=true;}else c.lineTo(X(q.x),Y(q.y));});c.stroke();
  if(Number.isFinite(value)){c.fillStyle="#fbbf24";c.beginPath();c.arc(X(values[spec.graphVar]),Y(value),5,0,Math.PI*2);c.fill();}
 }
 function update(){inputs.forEach(({v,out})=>out.textContent=fmt(values[v.name])+(v.unit?" "+v.unit:""));try{const v=evaluateExpression(rpn,values);readout.textContent=spec.output.label+" = "+fmt(v)+(spec.output.unit?" "+spec.output.unit:"");bar.style.width=Math.min(100,Math.abs(v)/(Math.max(1,Math.abs(v),...spec.variables.map(x=>Math.abs(x.max)))*.9)*100)+"%";graph(v);}catch(e){readout.textContent=spec.output.label+" = Not defined ("+e.message+")";bar.style.width="0%";graph(NaN);}}
 update();if(typeof ResizeObserver!=="undefined")new ResizeObserver(update).observe(root);return {destroy(){}};
}
