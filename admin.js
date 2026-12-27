import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const SUPABASE_URL="https://xljubqxcymevqcblkjzj.supabase.co";
const SUPABASE_KEY="sb_publishable_Qbd81fG117ynxNc5gwUB0g_MSz7qypy";
const db=createClient(SUPABASE_URL,SUPABASE_KEY);
const loginPanel=document.querySelector("#login-panel"),dashboard=document.querySelector("#dashboard");
const loginForm=document.querySelector("#login-form"),loginFeedback=document.querySelector("#login-feedback");
const dashboardFeedback=document.querySelector("#dashboard-feedback"),ordersList=document.querySelector("#orders-list");
const searchInput=document.querySelector("#search-orders");
let orders=[],quotes=[];
const statuses=["received","quoted","awaiting_payment","in_development","ready","delivered","cancelled"];
const escapeHtml=v=>String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
async function showSession(){
 const {data:{session}}=await db.auth.getSession();
 loginPanel.hidden=!!session;dashboard.hidden=!session;
 if(session)await loadOrders();
}
loginForm.addEventListener("submit",async e=>{
 e.preventDefault();loginFeedback.textContent="Signing in…";
 const v=Object.fromEntries(new FormData(loginForm).entries());
 const {error}=await db.auth.signInWithPassword({email:v.email,password:v.password});
 if(error){loginFeedback.textContent=error.message;return}
 await showSession();
});
document.querySelector("#signout").addEventListener("click",async()=>{await db.auth.signOut();orders=[];quotes=[];await showSession()});
document.querySelector("#refresh-orders").addEventListener("click",loadOrders);
searchInput.addEventListener("input",renderOrders);
async function loadOrders(){
 dashboardFeedback.textContent="Loading orders…";
 const {data,error}=await db.from("customer_orders").select("id,order_number,customer_name,customer_email,customer_phone,country,location,service_type,project_description,status,created_at").order("created_at",{ascending:false}).limit(100);
 if(error){dashboardFeedback.textContent=error.message;ordersList.innerHTML="";return}
 orders=data||[];
 if(orders.length){
  const result=await db.from("quotes").select("id,order_id,amount,currency,description,status,expires_at,created_at").in("order_id",orders.map(o=>o.id)).order("created_at",{ascending:false});
  if(result.error){quotes=[];dashboardFeedback.textContent="Orders loaded; quotations could not be loaded: "+result.error.message;}
  else quotes=result.data||[];
 }else quotes=[];
 if(!dashboardFeedback.textContent.startsWith("Orders loaded;"))dashboardFeedback.textContent=orders.length+" recent order(s)";
 renderOrders();
}
function renderOrders(){
 const term=searchInput.value.trim().toLowerCase();
 const shown=orders.filter(o=>[o.order_number,o.customer_name,o.customer_email,o.service_type].join(" ").toLowerCase().includes(term));
 if(!shown.length){ordersList.innerHTML='<div class="empty">No matching orders.</div>';return}
 ordersList.innerHTML=shown.map(o=>{
  const related=quotes.filter(q=>q.order_id===o.id);
  const quoteRows=related.length?related.map(q=>`<div class="quote-item"><span><strong>${escapeHtml(q.currency||"USD")} ${Number(q.amount).toFixed(2)}</strong><small>${escapeHtml(q.status)} · ${escapeHtml(q.description||"No description")}</small></span>${q.status==="draft"?`<button class="issue-quote" data-quote-id="${q.id}" type="button">Issue & email</button>`:""}</div>`).join(""):'<p class="order-meta">No quotations yet.</p>';
  return `<article class="order-card" data-id="${o.id}">
   <div class="order-top"><strong>${escapeHtml(o.order_number)}</strong><span class="order-meta">${escapeHtml(new Date(o.created_at).toLocaleString())}</span></div>
   <h2>${escapeHtml(o.customer_name)} — ${escapeHtml(o.service_type)}</h2>
   <p class="order-meta">${escapeHtml(o.customer_email)} · ${escapeHtml(o.customer_phone)} · ${escapeHtml(o.country)} ${escapeHtml(o.location||"")}</p>
   <p class="order-description">${escapeHtml(o.project_description)}</p>
   <div class="order-actions">
    <div><label>Order status<select class="status-select">${statuses.map(s=>`<option value="${s}" ${s===o.status?"selected":""}>${s.replaceAll("_"," ")}</option>`).join("")}</select></label><button class="save-status" type="button">Save status</button></div>
    <div class="quote-column"><form class="quote-box"><h3>Prepare quotation (draft)</h3><label>Amount<input name="amount" type="number" min="0.01" step="0.01" required></label><label>Currency<select name="currency"><option>USD</option><option>UGX</option></select></label><label>Scope / notes<textarea name="description" rows="2"></textarea></label><button type="submit">Create draft quote</button></form>
     <div class="quote-history"><h3>Quotations</h3><div class="quote-items">${quoteRows}</div></div></div>
   </div></article>`;
 }).join("");
 ordersList.querySelectorAll(".issue-quote").forEach(btn=>btn.addEventListener("click",async()=>{
  if(!confirm("Issue this quotation and email the customer a secure approval link?"))return;
  btn.disabled=true;dashboardFeedback.textContent="Issuing quotation…";
  const {data,error}=await db.functions.invoke("issue-quote",{body:{quote_id:btn.dataset.quoteId}});
  btn.disabled=false;
  if(error){dashboardFeedback.textContent=error.message||"Could not issue quotation.";return}
  if(data?.error){dashboardFeedback.textContent=data.error;return}
  dashboardFeedback.textContent=data?.message||"Quotation issued.";
  await loadOrders();
 }));
 ordersList.querySelectorAll(".save-status").forEach(btn=>btn.addEventListener("click",async()=>{
  const card=btn.closest(".order-card"),id=card.dataset.id,status=card.querySelector(".status-select").value;
  btn.disabled=true;
  const {error}=await db.from("customer_orders").update({status,updated_at:new Date().toISOString()}).eq("id",id);
  btn.disabled=false;
  if(error){dashboardFeedback.textContent=error.message;return}
  const item=orders.find(x=>x.id===id);if(item)item.status=status;
  dashboardFeedback.textContent="Order status updated.";
 }));
 ordersList.querySelectorAll(".quote-box").forEach(form=>form.addEventListener("submit",async e=>{
  e.preventDefault();const card=form.closest(".order-card"),order=orders.find(x=>x.id===card.dataset.id),v=Object.fromEntries(new FormData(form).entries());
  const amount=Number(v.amount);if(!Number.isFinite(amount)||amount<=0)return;
  const button=form.querySelector("button");button.disabled=true;
  const {error}=await db.from("quotes").insert({order_id:order.id,amount,currency:v.currency,description:v.description||null,status:"draft"});
  button.disabled=false;
  if(error){dashboardFeedback.textContent=error.message;return}
  dashboardFeedback.textContent="Draft quotation created for "+order.order_number+".";
  await loadOrders();
 }));
}
db.auth.onAuthStateChange((event)=>{if(event==="SIGNED_IN"||event==="SIGNED_OUT")showSession()});
showSession();
