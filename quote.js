import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const URL="https://xljubqxcymevqcblkjzj.supabase.co";
const KEY="sb_publishable_Qbd81fG117ynxNc5gwUB0g_MSz7qypy";
const db=createClient(URL,KEY);
const message=document.querySelector("#quote-message");
const actions=document.querySelector("#quote-actions");
const token=new URLSearchParams(location.search).get("token")||"";
let busy=false;
if(!/^[a-f0-9]{64}$/i.test(token)){message.textContent="This quotation link is missing or invalid. Please contact KIMULI Technologies."; }
else { actions.hidden=false; message.textContent="This secure link is ready. Choose whether to accept or decline the quotation."; }
async function decide(decision){
 if(busy)return;busy=true;actions.hidden=true;message.textContent="Recording your decision…";
 const {data,error}=await db.functions.invoke("quote-decision",{body:{token,decision}});
 if(error){message.textContent=error.message||"We could not record your decision. Please contact KIMULI Technologies.";actions.hidden=true;return;}
 message.textContent=data?.message||"Your decision has been recorded.";
}
document.querySelector("#accept-quote").addEventListener("click",()=>decide("accepted"));
document.querySelector("#decline-quote").addEventListener("click",()=>decide("declined"));
