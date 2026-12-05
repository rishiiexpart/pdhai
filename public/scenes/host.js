import { mountFormula } from "./formula.js";
import { mountStages } from "./stages.js";
const root=document.getElementById("scene-root");
let current=null,lastRender=null;
function showFallback(message){root.replaceChildren();const p=document.createElement("p");p.textContent=message;root.append(p);}
function render(data){
 if(!data||!["formula","stages"].includes(data.scene)||!data.spec){showFallback("This topic is using the standard Mimi classroom.");return;}
 try{
  current?.destroy?.();
  current=data.scene==="formula"?mountFormula(root,data.spec):mountStages(root,data.spec);
  lastRender=data;
 }catch(error){showFallback("Interactive scene unavailable: "+error.message);}
}
window.addEventListener("message",event=>{
 if(event.source!==window.parent||event.origin!==location.origin||!event.data||event.data.type!=="PADHAI_SMARTLEARN")return;
 const data=event.data;
 if(data.action==="render")render(data);
 else if(data.action==="point"){
  let note=document.getElementById("scene-narration");
  if(!note){note=document.createElement("p");note.id="scene-narration";note.className="scene-insight";root.append(note);}
  note.textContent=String(data.text||"").slice(0,500);
 }else if(data.action==="idle"){
  const note=document.getElementById("scene-narration");if(note)note.textContent="";
 }else if(data.action==="quiz"&&typeof data.question==="string"&&Array.isArray(data.options)&&data.options.length===4){
  const card=document.createElement("section");card.className="stage-readout";
  const question=document.createElement("strong");question.textContent=data.question;card.append(question);
  const choices=document.createElement("div");choices.className="variable-controls";
  const feedback=document.createElement("p");feedback.className="stage-caption";
  data.options.forEach((option,index)=>{const button=document.createElement("button");button.type="button";button.className="stage-node";button.textContent=String(option);button.addEventListener("click",()=>{
   if(!Number.isInteger(data.correctIndex)||data.correctIndex<0||data.correctIndex>3)return;
   [...choices.querySelectorAll("button")].forEach((item,i)=>{item.disabled=true;item.classList.toggle("active",i===data.correctIndex);});
   feedback.textContent=(index===data.correctIndex?"Correct. ":"Not quite. ")+String(data.explanation||"");});choices.append(button);});
  card.append(choices,feedback);root.append(card);
 }else if(data.action==="reset"&&lastRender)render(lastRender);
});
