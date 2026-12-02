import {track} from './analytics';

// Also used by account pages for the shared header. Bind once per document.
export function initializeHome(): void {
 if (document.body.dataset.homeBound) return;
 document.body.dataset.homeBound='true';
 const status=document.querySelector<HTMLElement>('#preview-status');
 let noticeTimer: ReturnType<typeof setTimeout>;
 document.addEventListener('click',event=>{
  const target=event.target instanceof Element?event.target:null;
  const control=target?.closest<HTMLElement>('[data-home-event], [data-preview], [data-catalog-retry]');
  if(!control || control.closest('[hidden]') || control.matches(':disabled,[aria-disabled="true"]')) return;
  const d=control.dataset;
  if('catalogRetry' in d){event.preventDefault();window.location.reload();return;}
  if(d.preview){
   event.preventDefault();
   if(status){clearTimeout(noticeTimer); status.textContent=d.preview; noticeTimer=setTimeout(()=>{status.textContent='';},7000);}
  }
  const position=Number(d.position);
  if(!Number.isInteger(position)||position<1) return;
  if(d.homeEvent==='product' && d.productId && d.productSlug &&
    (d.section==='new_arrivals'||d.section==='popular') &&
    (d.interaction==='image'||d.interaction==='name'||d.interaction==='bag')){
   track('product_clicked',{page:'home',product_id:d.productId,product_slug:d.productSlug,section:d.section,position,interaction:d.interaction,destination_state:'coming_soon'});
  }else if(d.homeEvent==='promotion' && d.promotionId &&
    (d.placement==='hero'||d.placement==='collection'||d.placement==='category'||d.placement==='view_all')){
   track('promotion_clicked',{page:'home',promotion_id:d.promotionId,placement:d.placement,position,
    ...(d.productId?{product_id:d.productId}:{}),...(d.categoryId?{category_id:d.categoryId}:{}),
    destination_state:d.destinationState==='in_page'?'in_page':'coming_soon'});
  }
 });
 document.querySelectorAll<HTMLElement>('[data-carousel]').forEach(carousel=>{
  const slides=[...carousel.querySelectorAll<HTMLElement>('[data-slide]')];
  if(!slides.length) return;
  const dots=[...carousel.querySelectorAll<HTMLButtonElement>('[data-slide-index]')]; let selected=0;
  const show=(index:number)=>{
   selected=(index+slides.length)%slides.length;
   slides.forEach((slide,i)=>{slide.hidden=i!==selected;});
   dots.forEach((dot,i)=>dot.setAttribute('aria-pressed',String(i===selected)));
   const live=carousel.querySelector('[data-slide-status]');
   if(live) live.textContent='Slide '+(selected+1)+' of '+slides.length;
  };
  dots.forEach((dot,i)=>dot.addEventListener('click',()=>show(i)));
  carousel.querySelectorAll<HTMLButtonElement>('[data-slide-step]').forEach(button=>button.addEventListener('click',()=>show(selected+Number(button.dataset.slideStep))));
 });
 const menu=document.querySelector<HTMLButtonElement>('[data-menu-toggle]');
 const navigation=document.querySelector<HTMLElement>('#home-navigation');
 const setMenu=(open:boolean)=>{menu?.setAttribute('aria-expanded',String(open));menu?.setAttribute('aria-label',open?'Close navigation':'Open navigation');navigation?.classList.toggle('home-navigation--open',open);};
 menu?.addEventListener('click',()=>setMenu(menu.getAttribute('aria-expanded')!=='true'));
 navigation?.addEventListener('click',()=>setMenu(false));
 document.addEventListener('keydown',event=>{if(event.key==='Escape'&&menu?.getAttribute('aria-expanded')==='true'){setMenu(false);menu.focus();}});
 matchMedia('(min-width: 1100px)').addEventListener('change',()=>setMenu(false));
}
initializeHome();
