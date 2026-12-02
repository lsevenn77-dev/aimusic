const status=document.querySelector('#gold-result'),historyLink=document.querySelector('#gold-history');
const callback=new URL(location.href),orderId=callback.searchParams.get('orderId'),paymentKey=callback.searchParams.get('paymentKey'),amountText=callback.searchParams.get('amount');
history.replaceState(null,'',callback.pathname);
if(/^ag_t_[\da-f]{32}$/.test(orderId||''))historyLink.href='/#gold?order='+encodeURIComponent(orderId);
if(callback.pathname.endsWith('/success')){
 const waiting='결제 상태를 확인할 수 없습니다. 중복 결제를 피하려면 충전 내역에서 기존 주문 결과를 먼저 확인해 주세요.';
 try {
  if(!/^ag_t_[\da-f]{32}$/.test(orderId||'')||!paymentKey||!/^\d{1,6}$/.test(amountText||''))throw Error();
  const r=await fetch('/api/gold/toss/confirm',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({orderId,paymentKey,amount:Number(amountText)})});
  if(!r.ok)throw Error();
  const {order}=await r.json();
  status.textContent=order?.state==='paid'?'결제가 승인되어 골드가 충전되었습니다.':order?.state==='cancelled'?'결제가 취소되었습니다.':waiting;
 }catch{status.textContent=waiting;}
}
