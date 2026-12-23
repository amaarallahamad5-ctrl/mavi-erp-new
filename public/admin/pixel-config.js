/* بيكسل ميتا — owner-only configuration (owner 10.12: «عايز أفعّل الميتا بيكسل»).
   The owner pastes the pixel id from Meta Events Manager; the storefront then
   loads the pixel ONLY after the consent banner opt-in. Clearing the id
   disables it completely. Honest status: without an id this panel says the
   pixel is OFF — nothing pretends to be measuring. */
(function(){
 'use strict';
 window.pixelConfigView=async function(){
  let current=null;
  try{current=(await api('/pixel-config')).pixel_id}catch(e){}
  const on=!!current;
  return `<section class="card" id="pixel-config-card"><h2>${btAdminText('بيكسل ميتا (Meta Pixel)','Meta Pixel')}</h2>
   <p>${btAdminText('الحالة الحالية:','Current status:')} <b id="pixel-status">${on?('✔ '+btAdminText('مفعّل — البيكسل بيشتغل للعميلات اللي وافقت على الإحصاءات','ON — loads for customers who accepted analytics')):('✘ '+btAdminText('غير مفعل — مفيش معرّف محفوظ، ومفيش أي بيكسل بيشتغل','OFF — no id saved, no pixel loads'))}</b></p>
   <p>${btAdminText('العميلات اللي ضغطوا «موافقة» في بانر الخصوصية بس هم اللي بيتتبعوا — مفيش تتبع قبل الموافقة، ومفيش سلوك مخفي للسيو (الصفحات نفسها نضيفة زي ما هي).','Only customers who pressed Accept in the privacy banner are tracked — nothing runs before consent, and crawlers see the same clean pages.')}</p>
   ${on?`<p class="mcart-note" style="margin:6px 0">${btAdminText('المعرّف المحفوظ:','Saved id:')} <code style="direction:ltr">${String(current).slice(0,3)}•••${String(current).slice(-3)}</code></p>`:''}
   <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
     <input id="pixel-id" inputmode="numeric" placeholder="${btAdminText('معرّف البيكسل (15–16 رقمًا) من مدير الأحداث في ميتا','Pixel id (15–16 digits) from Meta Events Manager')}" style="flex:1;min-width:260px;direction:ltr">
     <button type="button" class="btn primary" onclick="savePixelId()">${btAdminText('حفظ وتفعيل','Save & enable')}</button>
     ${on?`<button type="button" class="btn" onclick="clearPixelId()">${btAdminText('إيقاف البيكسل','Disable pixel')}</button>`:''}
   </div>
   <p style="font-size:12px;color:#5d6772;margin-top:10px">${btAdminText('فين تجيبي المعرّف؟ events managers بتاع ميتا (business.facebook.com/events_manager) → مصادر البيانات → البيكسل بتاع صفحة Mavi Brand → انسخي رقم الـID.','Where to find it: Meta Events Manager (business.facebook.com/events_manager) → Data sources → the pixel for the Mavi Brand page → copy the id.')}</p>
   </section>`;
 };
 window.savePixelId=async function(){
  const id=($('pixel-id').value||'').trim();
  try{const r=await api('/pixel-config',{method:'PUT',body:{pixel_id:id}});toast(btAdminText('اتفعّل البيكسل بالمعرّف الجديد','Pixel enabled with the new id'));render()}catch(e){toast(e.message)}
 };
 window.clearPixelId=async function(){
  if(!confirm(btAdminText('توقفي البيكسل تمامًا؟','Disable the pixel completely?')))return;
  try{await api('/pixel-config',{method:'PUT',body:{pixel_id:''}});render()}catch(e){toast(e.message)}
 };
})();
