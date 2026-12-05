const el=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=text;return n;};
export function mountStages(root,spec){
 if(!spec||spec.type!=="stages"||!["flow","timeline","cycle"].includes(spec.layout)||!Array.isArray(spec.stages)||spec.stages.length<3||spec.stages.length>7)throw Error("Invalid stages spec");
 root.replaceChildren();const title=el("h2","scene-title",spec.title),caption=el("p","scene-insight","Choose a stage to explore how the process works."),diagram=el("div","stage-diagram "+spec.layout),controls=el("div","stage-controls"),range=el("input","stage-slider"),readout=el("div","stage-readout"),task=el("p","scene-task","Try this: "+spec.tryThis);
 range.type="range";range.min="1";range.max=String(spec.stages.length);range.step="1";range.value="1";range.setAttribute("aria-label","Active stage");
 const nodes=spec.stages.map((s,i)=>{const node=el("button","stage-node",s.label);node.type="button";node.addEventListener("click",()=>{range.value=String(i+1);update();});diagram.append(node);return node;});
 controls.append(el("span","stage-control-label","Stage"),range,el("span","stage-count",spec.stages.length+" steps"));root.append(title,caption,diagram,controls,readout,task);
 function update(){const i=Number(range.value)-1;nodes.forEach((n,j)=>{n.classList.toggle("active",i===j);n.classList.toggle("done",j<i);n.setAttribute("aria-pressed",String(i===j));});readout.replaceChildren(el("strong","stage-current","Stage "+(i+1)+": "+spec.stages[i].label),el("p","stage-caption",spec.stages[i].caption));}
 range.addEventListener("input",update);update();return {destroy(){}};
}
