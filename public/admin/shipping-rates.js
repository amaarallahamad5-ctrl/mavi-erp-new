/* تكلفة الشحن حسب المحافظة — owner-maintained delivery fees (owner 10.12).
   The storefront reads these rates to show shipping as its own line next to
   the dress price: سعر الفستان + الشحن + الإجمالي. A governorate without a
   rate stays honestly "تحدد بعد المراجعة" — the system never guesses a fee,
   and production cost is never mixed into either line. */
(function(){
 'use strict';
 const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 window.shippingRatesView=async function(){
  let rates=[];
  try{rates=(await api('/shipping-rates')).rates||[]}catch(e){}
  const rows=rates.map(r=>`<tr><td>${esc(r.governorate)}</td><td>${Number(r.fee).toLocaleString('en-US')} ج.م</td><td><button type="button" class="btn sm" data-gov="${esc(r.governorate)}" onclick="removeShipRate(this.dataset.gov)">${btAdminText('حذف','Remove')}</button></td></tr>`).join('');
  return `<section class="card" id="ship-rates-card"><h2>${btAdminText('تكلفة الشحن حسب المحافظة','Shipping rates by governorate')}</h2>
   <p>${btAdminText('سعر الفستان بيظهر للعميلة لوحده، وتكلفة الشحن لوحدها، والإجمالي المطلوب للدفع للاثنين مع بعض. المحافظة اللي مالهاش سعر مسجل هنا بتظهر للعميلة «تحدد بعد المراجعة» — مفيش أي تقدير عشوائي.','The customer sees the dress price on its own, shipping on its own, and the total for both. A governorate without a rate shows "quoted after review" — nothing is guessed.')}</p>
   <table class="admin-table" id="ship-rates-table"><thead><tr><th>${btAdminText('المحافظة','Governorate')}</th><th>${btAdminText('تكلفة الشحن','Shipping fee')}</th><th></th></tr></thead><tbody>${rows||`<tr><td colspan="3">${btAdminText('مفيش أسعار مسجلة لسه — ضيفي أول محافظة من الفورم تحت.','No rates yet — add the first governorate below.')}</td></tr>`}</tbody></table>
   <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
     <input id="ship-gov" placeholder="${btAdminText('اسم المحافظة (مثال: الجيزة)','Governorate (e.g. Giza)')}" maxlength="80" style="flex:1;min-width:180px">
     <input id="ship-fee" type="number" min="0" step="1" placeholder="${btAdminText('التكلفة بالجنيه','Fee in EGP')}" style="width:170px">
     <button type="button" class="btn primary" onclick="saveShipRate()">${btAdminText('حفظ السعر','Save rate')}</button>
   </div></section>`;
 };
 window.saveShipRate=async function(){
  const gov=($('ship-gov').value||'').trim(),fee=Number($('ship-fee').value);
  if(gov.length<2){toast(btAdminText('اكتبي اسم المحافظة','Enter the governorate name'));return}
  if(!Number.isInteger(fee)||fee<0){toast(btAdminText('اكتبي تكلفة صحيحة بالجنيه','Enter a valid fee in EGP'));return}
  try{await api('/shipping-rates',{method:'PUT',body:{governorate:gov,fee}});toast(btAdminText('اتسجل سعر الشحن','Rate saved'));$('ship-gov').value='';$('ship-fee').value='';render()}catch(e){toast(e.message)}
 };
 window.removeShipRate=async function(gov){
  if(!confirm(btAdminText('تشيلي سعر شحن '+gov+'؟','Remove the shipping rate for '+gov+'?')))return;
  try{await api('/shipping-rates/'+encodeURIComponent(gov),{method:'DELETE'});render()}catch(e){toast(e.message)}
 };
})();
