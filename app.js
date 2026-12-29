(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = v => String(v ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const main=$('main'), nav=$('nav'), dialog=$('dialog');
  const cfg=window.MED_CONFIG || {};
  let client, user=null, data={}, revision=0, doctors=[], services=[], bookings=[], page='home', busy=false, sessionId=null;
  let selectedDoctor=null, selectedSlot=null, toastTimer, dailyCounts=[];
  const notify = msg => { $('notice').textContent=msg; clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('notice').textContent='',5000); };
  const fail = e => {console.error(e);notify(e?.message || 'Не удалось выполнить действие');};
  const role = () => user?.app_metadata?.role || 'patient';
  const today = () => {
    const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Almaty',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
    const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day;
  };
  const formatDate = t => new Date(t).toLocaleString('ru-RU',{timeZone:'Asia/Almaty',dateStyle:'medium',timeStyle:'short'});
  const button = (text,action,extra='') => `<button type="button" class="primary" data-action="${action}" ${extra}>${text}</button>`;
  const empty = text => `<p class="muted">${esc(text)}</p>`;
  const defaults = () => ({profile:{name:''},notes:[],documents:[],favorites:[],ratings:{}});
  function openDialog(html){$('dialogContent').innerHTML=html+ '<div class="actions"><button type="button" class="secondary" data-action="close">Закрыть</button></div>';if(!dialog.open)dialog.showModal();}
  function authScreen(mode='login'){
    nav.innerHTML='';$('session').innerHTML='';
    main.innerHTML=`<div class="auth panel"><h1>Med Portal</h1><p class="muted">Войдите или создайте тестовый аккаунт.</p>
    <div class="actions">${button('Вход','auth-login')}<button class="secondary" data-action="auth-register">Регистрация</button></div>
    <form id="authForm" class="stack" data-mode="${mode}" style="margin-top:18px">
      <h2>${mode==='login'?'Вход':'Регистрация'}</h2>
      <label>Тестовый email<input name="email" type="email" required autocomplete="email" placeholder="test-123@example.invalid"></label>
      <label>Пароль<input name="password" type="password" required minlength="6" autocomplete="${mode==='login'?'current-password':'new-password'}"></label>
      <button class="primary" type="submit">${mode==='login'?'Войти':'Создать аккаунт'}</button>
    </form><p class="muted" style="margin-top:14px">Подтверждение email отключено для теста. Используйте вымышленный адрес и сохраните пароль. Восстановление по почте недоступно. Не вводите реальные медицинские данные.</p></div>`;
  }
  async function loadCloud(session){
    const id=session?.user?.id;
    if(!id){user=null;sessionId=null;data={};revision=0;doctors=[];services=[];bookings=[];page='home';authScreen();return;}
    if(sessionId===id && user)return;
    sessionId=id;user=session.user;data=defaults();revision=0;page='home';
    main.innerHTML='<p>Загрузка данных из облака…</p>';nav.innerHTML='';$('session').innerHTML='';
    try{
      const [state,docs,svc,appt]=await Promise.all([
        client.from('user_state').select('data,revision').eq('user_id',id).maybeSingle(),
        client.from('doctors').select('*').order('name'),
        client.from('services').select('*').order('category'),
        client.from('appointments').select('*').eq('user_id',id).order('starts_at')
      ]);
      if(sessionId!==id)return;
      for(const r of [state,docs,svc,appt])if(r.error)throw r.error;
      if(state.data){data={...defaults(),...state.data.data};revision=state.data.revision;}
      doctors=docs.data;services=svc.data;bookings=appt.data;render();
    }catch(e){if(sessionId===id){sessionId=null;user=null;authScreen();fail(e);}}
  }
  async function save(next){
    if(!user || busy)throw Error('Дождитесь завершения сохранения');
    busy=true;const id=user.id;
    try{
      let result;
      if(revision===0) result=await client.from('user_state').insert({user_id:id,data:next,revision:1}).select('revision').single();
      else result=await client.from('user_state').update({data:next,revision:revision+1,updated_at:new Date().toISOString()})
        .eq('user_id',id).eq('revision',revision).select('revision').maybeSingle();
      if(result.error || !result.data)throw Error('Не удалось сохранить. Возможно, данные изменены на другом устройстве. Войдите заново и повторите действие.');
      if(user?.id!==id)return;
      data=next;revision=result.data.revision;notify('Сохранено в облаке');
    }finally{busy=false;}
  }
  function render(){
    if(!user){authScreen();return;}
    $('session').innerHTML=`<div class="row"><small>${esc(data.profile?.name || user.email)}</small><button class="secondary" data-action="logout">Выйти</button></div>`;
    const sections=[['home','Главная'],['doctors','Врачи'],['services','Услуги'],['profile','Профиль'],['bookings','Мои записи'],['notes','Медкарта']];
    if(role()==='admin')sections.push(['admin','Администрирование']);
    if(role()==='doctor')sections.push(['doctor-panel','Панель врача']);
    nav.innerHTML=sections.map(([id,label])=>`<button data-page="${id}" class="${page===id?'active':''}">${label}</button>`).join('');
    if(page==='home'){
      main.innerHTML=`<section class="hero"><small style="color:#d6f5f3">MED PORTAL</small><h1>Забота о здоровье начинается здесь</h1>
      <p>Выберите специалиста и доступное время для записи на приём.</p>${button('Выбрать врача','go-doctors')}</section>
      <div class="grid"><div class="card"><div class="metric">${doctors.length}</div>Специалистов</div>
      <div class="card"><div class="metric">${services.length}</div>Услуг</div>
      <div class="card"><div class="metric">${bookings.length}</div>Ваших записей</div></div>
      <div class="panel">Учебный портал. Используйте только вымышленные данные. Время приёма указано по Алматы.</div>`;
    } else if(page==='doctors'){
      main.innerHTML=`<h2>Врачи</h2><div class="filters"><input id="search" placeholder="Имя или специальность" aria-label="Поиск">
      <select id="specialty" aria-label="Специальность"><option value="">Все специальности</option>${[...new Set(doctors.map(d=>d.specialty))].map(s=>`<option>${esc(s)}</option>`).join('')}</select></div><div class="grid" id="doctorGrid"></div>`;
      $('search').oninput=drawDoctors;$('specialty').onchange=drawDoctors;drawDoctors();
    } else if(page==='services'){
      main.innerHTML='<h2>Услуги и цены</h2><div class="grid">'+services.map(s=>`<div class="card"><span class="tag">${esc(s.category)}</span><h3>${esc(s.name)}</h3><strong>${s.price} ₸</strong></div>`).join('')+'</div>';
    } else if(page==='profile'){
      main.innerHTML=`<h2>Мой профиль</h2><form id="profileForm" class="panel stack"><label>Имя<input name="name" value="${esc(data.profile?.name)}" required maxlength="100"></label>
      <label>Email<input value="${esc(user.email)}" disabled></label><button class="primary">Сохранить</button></form>`;
    } else if(page==='bookings'){
      main.innerHTML='<h2>Мои записи</h2>'+(bookings.length?bookings.map(b=>`<div class="panel"><h3>${esc(doctors.find(d=>d.id===b.doctor_id)?.name || b.doctor_id)}</h3>
      <p>${esc(formatDate(b.starts_at))} · Алматы</p><button class="secondary danger" data-cancel="${esc(b.id)}">Отменить</button></div>`).join(''):empty('Записей пока нет.'));
    } else if(page==='notes'){
      main.innerHTML=`<h2>Личная медкарта</h2><p class="muted">Только вымышленные записи для тестирования.</p>
      <form id="noteForm" class="panel stack"><label>Заметка<textarea name="note" required maxlength="5000"></textarea></label><button class="primary">Добавить</button></form>
      ${(data.notes||[]).map((n,i)=>`<div class="panel"><p style="white-space:pre-wrap">${esc(n.text)}</p><small>${esc(n.date)}</small>
      <div><button class="secondary" data-note-delete="${i}">Удалить</button></div></div>`).join('')}
      <h3>Документы</h3><form id="docForm" class="panel stack"><input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png" required><button class="primary">Загрузить тестовый файл</button></form>
      ${(data.documents||[]).map((d,i)=>`<div class="panel"><p>${esc(d.name)}</p><div class="actions"><button class="secondary" data-doc-open="${i}">Скачать</button><button class="secondary" data-doc-delete="${i}">Удалить</button></div></div>`).join('')}`;
    } else if(page==='doctor-panel' && role()==='doctor'){
      main.innerHTML='<h2>Панель врача</h2><p class="muted">Записи к назначенному специалисту на ближайшие 7 дней.</p>'+
      (dailyCounts.length?dailyCounts.map(x=>`<div class="panel row"><strong>${esc(x.day)}</strong><span class="tag">${x.count} записей</span></div>`).join(''):empty('Записей на ближайшие 7 дней нет.'));
    } else if(page==='admin' && role()==='admin'){
      main.innerHTML='<h2>Администрирование</h2><p>Редактирование цен и графиков доступно администраторам проекта.</p>'+
      services.map(s=>`<form class="panel row" data-price-id="${esc(s.id)}"><strong>${esc(s.name)}</strong><input name="price" type="number" min="0" required value="${s.price}" style="width:100px"><button class="primary">Сохранить</button></form>`).join('')+
      doctors.map(d=>`<form class="panel stack" data-hours-id="${esc(d.id)}"><h3>${esc(d.name)}</h3><label>График JSON (1–7, время начала и конца)<textarea name="hours" required>${esc(JSON.stringify(d.hours))}</textarea></label><button class="primary">Сохранить график</button></form>`).join('');
    }
  }
  function drawDoctors(){
    const q=$('search').value.toLocaleLowerCase('ru'),spec=$('specialty').value;
    const list=doctors.filter(d=>(d.name+' '+d.specialty).toLocaleLowerCase('ru').includes(q)&&(!spec||d.specialty===spec));
    $('doctorGrid').innerHTML=list.length?list.map(d=>`<article class="card"><div class="avatar">${esc(d.name.split(' ').map(x=>x[0]).join(''))}</div>
      <h3>${esc(d.name)}</h3><span class="tag">${esc(d.specialty)}</span><p class="muted">Опыт: ${esc(d.experience)}</p>
      <p>${esc(d.description)}</p><div class="actions">${button('Записаться','book',`data-id="${esc(d.id)}"`)}
      <button class="secondary" data-favorite="${esc(d.id)}">${(data.favorites||[]).includes(d.id)?'★ В избранном':'☆ Избранное'}</button>
      <button class="secondary" data-rate="${esc(d.id)}">Оценить</button></div></article>`).join(''):empty('Врачи не найдены.');
  }
  async function bookingDialog(id){
    selectedDoctor=doctors.find(d=>d.id===id);selectedSlot=null;if(!selectedDoctor)return;
    openDialog(`<h2>Запись на приём</h2><p>${esc(selectedDoctor.name)}</p><label>Дата по Алматы<input type="date" id="bookDay" min="${today()}" value="${today()}"></label>
    <div id="slots" class="slot" style="margin:12px 0"></div><button class="primary" id="confirmBook" disabled data-action="confirm-book">Подтвердить запись</button>`);
    $('bookDay').onchange=()=>loadSlots();await loadSlots();
  }
  async function loadSlots(){
    selectedSlot=null;const date=$('bookDay')?.value, id=selectedDoctor?.id;
    if(!date||!id)return;
    $('confirmBook').disabled=true;$('slots').textContent='Загрузка…';
    const r=await client.rpc('available_slots',{p_doctor:id,p_day:date});
    if(!$('slots') || $('bookDay').value!==date || selectedDoctor?.id!==id)return;
    if(r.error){$('slots').textContent='Ошибка загрузки';fail(r.error);return;}
    $('slots').innerHTML=r.data.length?r.data.map(x=>`<button type="button" class="secondary" data-slot="${esc(x.slot)}">${esc(new Date(x.slot).toLocaleTimeString('ru-RU',{timeZone:'Asia/Almaty',hour:'2-digit',minute:'2-digit'}))}</button>`).join(''):empty('Нет свободного времени.');
  }
  async function reloadBookings(){
    const r=await client.from('appointments').select('*').eq('user_id',user.id).order('starts_at');if(r.error)throw r.error;bookings=r.data;
  }
  async function refreshCatalog(){
    const [a,b]=await Promise.all([client.from('doctors').select('*').order('name'),client.from('services').select('*').order('category')]);
    if(a.error||b.error)throw a.error||b.error;doctors=a.data;services=b.data;
  }
  document.addEventListener('click',async e=>{
    const el=e.target.closest('button');if(!el)return;
    try{
      if(el.dataset.page && user){
        if(el.dataset.page==='doctor-panel' && role()==='doctor'){
          const r=await client.rpc('doctor_daily_counts');if(r.error)throw r.error;dailyCounts=r.data;
        }
        page=el.dataset.page;render();return;
      }
      if(el.dataset.action==='close'){dialog.close();return;}
      if(el.dataset.action==='auth-login'){authScreen('login');return;}
      if(el.dataset.action==='auth-register'){authScreen('register');return;}
      if(el.dataset.action==='logout'){const r=await client.auth.signOut();if(r.error)throw r.error;return;}
      if(!user)return;
      if(el.dataset.action==='go-doctors'){page='doctors';render();}
      if(el.dataset.action==='book')await bookingDialog(el.dataset.id);
      if(el.dataset.slot){selectedSlot=el.dataset.slot;$('slots').querySelectorAll('button').forEach(b=>b.classList.toggle('selected',b===el));$('confirmBook').disabled=false;}
      if(el.dataset.action==='confirm-book' && selectedDoctor && selectedSlot){
        el.disabled=true;
        const r=await client.rpc('book_slot',{p_doctor:selectedDoctor.id,p_slot:selectedSlot});
        if(r.error){await loadSlots();throw Error('Время недоступно. Выберите другой слот.');}
        await reloadBookings();dialog.close();page='bookings';render();notify('Запись сохранена в облаке');
      }
      if(el.dataset.favorite){const next=structuredClone(data),id=el.dataset.favorite;next.favorites=next.favorites.includes(id)?next.favorites.filter(x=>x!==id):[...next.favorites,id];await save(next);drawDoctors();}
      if(el.dataset.rate){
        const d=doctors.find(x=>x.id===el.dataset.rate);
        openDialog(`<h2>Оценка врача</h2><p>${esc(d.name)}</p><form id="ratingForm" data-doctor="${esc(d.id)}" class="stack">
        <label>Оценка<select name="rating">${[5,4,3,2,1].map(n=>`<option value="${n}" ${data.ratings[d.id]?.rating===n?'selected':''}>${n}</option>`).join('')}</select></label>
        <label>Комментарий<textarea name="comment" maxlength="1000">${esc(data.ratings[d.id]?.comment||'')}</textarea></label>
        <button class="primary">Сохранить</button></form>`);
      }
      if(el.dataset.cancel && confirm('Отменить запись?')){
        const r=await client.from('appointments').delete().eq('id',el.dataset.cancel).eq('user_id',user.id);if(r.error)throw r.error;await reloadBookings();render();notify('Запись отменена');
      }
      if(el.dataset.noteDelete!==undefined && confirm('Удалить заметку?')){const next=structuredClone(data);next.notes.splice(Number(el.dataset.noteDelete),1);await save(next);render();}
      if(el.dataset.docOpen!==undefined){
        const d=data.documents[Number(el.dataset.docOpen)];const r=await client.storage.from('medportal-documents').download(d.path);if(r.error)throw r.error;
        const url=URL.createObjectURL(r.data),a=document.createElement('a');a.href=url;a.download=d.name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
      }
      if(el.dataset.docDelete!==undefined && confirm('Удалить файл из облака?')){
        const i=Number(el.dataset.docDelete),d=data.documents[i];const r=await client.storage.from('medportal-documents').remove([d.path]);if(r.error)throw r.error;
        const next=structuredClone(data);next.documents.splice(i,1);await save(next);render();
      }
    }catch(err){fail(err);}
  });
  document.addEventListener('submit',async e=>{
    const form=e.target;e.preventDefault();const f=new FormData(form);const submit=form.querySelector('button[type=submit],button:not([type])');if(submit)submit.disabled=true;
    try{
      if(form.id==='authForm'){
        const credentials={email:String(f.get('email')).trim().toLowerCase(),password:String(f.get('password'))};
        if(form.dataset.mode==='register' && !credentials.email.endsWith('.invalid'))throw Error('Для теста используйте вымышленный адрес с окончанием .invalid');
        const r=form.dataset.mode==='login'?await client.auth.signInWithPassword(credentials):await client.auth.signUp(credentials);
        if(r.error)throw r.error;
        if(!r.data.session)notify('Сессия не создана. Проверьте настройку Confirm email в Supabase.');
        return;
      }
      if(!user)return;
      if(form.id==='profileForm'){const next=structuredClone(data);next.profile={name:String(f.get('name')).trim()};await save(next);render();}
      if(form.id==='noteForm'){const next=structuredClone(data);next.notes.push({text:String(f.get('note')).trim(),date:new Date().toLocaleDateString('ru-RU')});await save(next);render();}
      if(form.id==='ratingForm'){
        const next=structuredClone(data);next.ratings[form.dataset.doctor]={rating:Number(f.get('rating')),comment:String(f.get('comment')).trim()};
        await save(next);dialog.close();drawDoctors();
      }
      if(form.id==='docForm'){
        const file=f.get('file');if(!file?.size || file.size>5242880 || !['application/pdf','image/jpeg','image/png'].includes(file.type))throw Error('Допустимы PDF, JPG, PNG до 5 МБ');
        const path=user.id+'/'+crypto.randomUUID()+'.'+({'application/pdf':'pdf','image/jpeg':'jpg','image/png':'png'}[file.type]);
        const r=await client.storage.from('medportal-documents').upload(path,file,{contentType:file.type,upsert:false});if(r.error)throw r.error;
        const next=structuredClone(data);next.documents.push({name:file.name,path});
        try{await save(next);}catch(err){await client.storage.from('medportal-documents').remove([path]);throw err;}render();
      }
      if(form.dataset.priceId && role()==='admin'){
        const r=await client.from('services').update({price:Number(f.get('price'))}).eq('id',form.dataset.priceId).select('id').single();if(r.error)throw r.error;await refreshCatalog();render();notify('Цена сохранена');
      }
      if(form.dataset.hoursId && role()==='admin'){
        const hours=JSON.parse(String(f.get('hours')));
        if(!hours || Array.isArray(hours) || Object.entries(hours).some(([day,h])=>!/^([1-7])$/.test(day)||!Array.isArray(h)||h.length!==2||h.some(t=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(t))||h[0]>=h[1]))throw Error('Проверьте формат графика');
        const r=await client.from('doctors').update({hours}).eq('id',form.dataset.hoursId).select('id').single();if(r.error)throw r.error;await refreshCatalog();render();notify('График сохранён');
      }
    }catch(err){fail(err);}finally{if(submit)submit.disabled=false;}
  });
  async function start(){
    if(!cfg.url || !cfg.key){main.innerHTML='<div class="panel"><h2>Требуется настройка Supabase</h2><p>Укажите публичные параметры проекта при сборке.</p></div>';return;}
    client=window.supabase.createClient(cfg.url,cfg.key,{auth:{persistSession:true,autoRefreshToken:true,detectSessionInUrl:false}});
    client.auth.onAuthStateChange((_event,session)=>{setTimeout(()=>loadCloud(session).catch(fail),0);});
  }
  start().catch(fail);
})();
