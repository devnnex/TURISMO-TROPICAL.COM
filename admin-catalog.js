(() => {
  'use strict';
  const {esc,icon,money,date,modal,closeModal,toast}=TT;
  let packages=null, destinations=[], root, version=0, query='';
  const fields={
    trips:[
      ['name','Nombre del plan'],['description','Descripción','textarea'],['days','Días','number',1],['nights','Noches','number',0],
      ['activities','Actividades (una por línea)','textarea'],['active','Visible para viajeros','checkbox'],['demo','Plan de demostración','checkbox'],
    ],
    destinations:[['name','Destino'],['country','País'],['description','Descripción','textarea']],
    policies:[
      ['accommodation','Alojamiento'],['meals','Alimentación'],['transport','Transporte'],
      ['includes','Servicios incluidos','textarea'],['excludes','Servicios no incluidos','textarea'],
      ['payment_terms','Condiciones de pago','textarea'],['changes','Cambios','textarea'],
      ['cancellation','Cancelación','textarea'],['withdrawal_and_refunds','Devoluciones','textarea'],
      ['disclaimer','Notas al viajero','textarea'],['demo','Condiciones de demostración','checkbox'],
    ],
    departures:[
      ['departure_date','Fecha de salida','date'],['departure_time','Hora de salida','time'],
      ['return_date','Fecha de regreso','date'],['return_time','Hora de regreso','time'],
      ['origin','Ciudad de salida'],['meeting_point','Punto de encuentro'],['capacity','Capacidad','number',1],
      ['status','Estado','select'],['demo','Salida de demostración','checkbox'],
    ],
    fares:[['label','Nombre de la tarifa'],['price','Precio por persona','number',0],['active','Tarifa disponible','checkbox'],['demo','Tarifa de demostración','checkbox']],
  };
  const titles={trips:'Editar plan',destinations:'Editar destino',policies:'Editar condiciones',departures:'Editar salida',fares:'Editar tarifa'};
  const statuses={available:'Abierta',full:'Completa',closed:'Cerrada',cancelled:'Cancelada'};
  const cities=()=>packages||[];
  const isCurrent=()=>root?.isConnected&&location.hash==='#destinations';
  const fold=value=>String(value||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const price=(minor,currency='COP')=>currency==='COP'?money(Number(minor)/100):
    new Intl.NumberFormat('es-CO',{style:'currency',currency}).format(Number(minor)/100);
  const asset=value=>/^(assets\/[a-z0-9_.-]+|https:\/\/[^<>"\s]+)$/i.test(value||'')?value:'';
  const button=(label,action,index,departure='',fare='')=>
    `<button type="button" class="secondary" data-catalog-action="${action}" data-plan="${esc(index)}" data-departure="${esc(departure)}" data-fare="${esc(fare)}">${esc(label)}</button>`;

  function card(item,expanded){
    const {trip,destination}=item;
    const image=asset(trip.image_url||destination?.image_url);
    const rows=item.departures.map(({departure:d,fares})=>{
      const available=Math.max(0,Number(d.capacity)-Number(d.seats_reserved||0)-Number(d.seats_held||0));
      return `<details class="catalog-departure" data-date-id="${esc(d.id)}" ${expanded.has(d.id)?'open':''}><summary><span><strong>${esc(date(d.departure_date))}</strong>
        <small>${esc([d.departure_time,d.origin].filter(Boolean).join(' · '))}</small></span>
        <span class="catalog-departure-status">${esc(statuses[d.status]||d.status)} · ${available} cupos</span></summary>
        <div class="catalog-departure-body">
          ${d.meeting_point?`<p>${esc(d.meeting_point)}</p>`:''}
          <div class="catalog-fares">${fares.map(fare=>`<div><span>${esc(fare.label)}</span><strong>${esc(price(fare.amount_minor,fare.currency))}</strong>
          ${button('Editar','fares',trip.id,d.id,fare.id)}</div>`).join('')}</div>
          ${button('Editar salida','departures',trip.id,d.id)}
        </div></details>`;
    }).join('');
    return `<article class="panel catalog-plan">
      <div class="catalog-plan-hero ${image?'has-image':''}">${image?`<img src="${esc(image)}" alt="" loading="lazy">`:icon('map-pin')}
      <div><p>${esc(destination?.name||trip.country)}</p><h2>${esc(trip.name)}</h2></div></div>
      <div class="catalog-plan-body"><div class="catalog-meta"><span>${trip.days} días · ${trip.nights} noches</span>
      <span class="catalog-status" data-active="${trip.active===true}">${trip.active?'Publicado':'Oculto'}</span>${trip.demo?'<span>Demostración</span>':''}</div>
      <div class="catalog-actions">${button('Editar plan','trips',trip.id)}
      ${destination?button('Destino','destinations',trip.id):''}${item.policy?button('Condiciones','policies',trip.id):''}</div>
      <div class="catalog-plan-dates"><h3>Salidas y tarifas</h3>${button('Nueva salida','new-departure',trip.id)}</div>
      ${rows||'<p class="catalog-empty">Aún no hay salidas programadas.</p>'}</div></article>`;
  }

  function renderResults(){
    const list=root?.querySelector('#catalogPlans');
    if(!list)return;
    const search=fold(query),assigned=new Set(cities().map(item=>item.trip.destination_id));
    const matching=cities().filter(item=>fold([item.trip.name,item.destination?.name,item.trip.country].join(' ')).includes(search));
    const other=destinations.filter(item=>!assigned.has(item.id)&&fold([item.name,item.country].join(' ')).includes(search));
    const expanded=new Set([...list.querySelectorAll('details[open]')].map(element=>element.dataset.dateId));
    list.innerHTML=matching.map(item=>card(item,expanded)).join('')+
      other.map(item=>`<article class="panel catalog-plan"><div class="catalog-plan-body"><h2>${esc(item.name)}</h2><p>${esc(item.country)}</p>
        ${button('Editar destino','standalone-destination',item.id)}</div></article>`).join('');
    if(!matching.length&&!other.length)list.innerHTML='<p class="catalog-empty">No se encontraron destinos o planes con ese nombre.</p>';
  }

  async function refresh(force=false){
    const attempt=++version;
    const status=root.querySelector('#catalogLoadStatus');
    status.textContent=packages?'Consultando el catálogo…':'Cargando los planes…';
    try{
      const received=await TT_REMOTE.readCatalog(force);
      if(attempt!==version||!isCurrent())return;
      ({packages,destinations}=received);
      status.textContent='';
      root.querySelector('#newCatalogPlan').disabled=!packages.length;
      renderResults();
    }catch{
      if(attempt===version&&isCurrent())status.textContent='No pudimos abrir el catálogo. Pulsa Actualizar para intentarlo de nuevo.';
    }
  }

  function activities(trip){
    try{return JSON.parse(trip.itinerary_json||'[]').map(item=>item.activity).filter(Boolean).join('\n');}
    catch{return '';}
  }

  function field([key,label,type='text',min],values){
    const value=values[key]??'';
    if(type==='checkbox')return `<label class="catalog-checkbox"><input name="${key}" type="checkbox" ${value?'checked':''}>${label}</label>`;
    if(type==='textarea')return `<label class="full">${label}<textarea name="${key}" rows="3" maxlength="${key==='activities'?2000:1800}">${esc(value)}</textarea></label>`;
    if(type==='select'){
      const options=Object.entries(statuses).filter(([id])=>id!=='full'||value==='full');
      return `<label>${label}<select name="${key}">${options.map(([id,name])=>`<option value="${id}" ${id===value?'selected':''}>${name}</option>`).join('')}</select></label>`;
    }
    const caption=key==='price'?`${label} (${esc(values.currency||'COP')})`:label;
    return `<label>${caption}<input name="${key}" type="${type}" value="${esc(value)}" ${type==='number'?`min="${min}" step="${key==='price'?'0.01':'1'}"`:'maxlength="180"'} ${['name','label','days','nights','capacity','origin','departure_date','return_date','price'].includes(key)?'required':''}></label>`;
  }

  function edit(entity,record,options={}){
    const spec=fields[entity],isCopy=!!options.copy;
    const values={...record,activities:entity==='trips'?activities(record):'',price:Number(record.amount_minor||0)/100};
    if(isCopy&&entity==='trips'){values.name='';values.active=false;}
    if(options.newDeparture){Object.assign(values,{departure_date:'',return_date:'',status:'closed',demo:options.plan.demo});}
    const formId='catalogEditForm',title=options.title||titles[entity];
    const editFields=isCopy&&entity==='trips'?spec.filter(([key])=>key!=='active'&&key!=='demo'):spec;
    modal(title,`<form id="${formId}" class="modal-form"><div class="form-grid">${editFields.map(def=>field(def,values)).join('')}</div>
      ${options.templates?.length?`<label>Copiar tarifas de<select name="copy_from">${options.templates.map(item=>`<option value="${esc(item.id)}">${esc(TT.reference(item,'SAL'))} · ${esc(date(item.departure_date))}</option>`).join('')}</select></label>`:''}
      <p class="form-error" role="alert" hidden></p><div class="modal-actions"><button class="secondary" type="button" data-close-modal>Volver</button><button class="primary" type="submit">${options.submit||'Guardar'}</button></div></form>`);
    const form=document.getElementById(formId);
    let operation,previousPayload;
    form.onsubmit=async event=>{
      event.preventDefault();
      const error=form.querySelector('[role=alert]'),submit=form.querySelector('[type=submit]'),data=new FormData(form);
      error.hidden=true;submit.disabled=true;
      const changed={};
      for(const [key,,type] of editFields){
        const original=values[key]??'';
        const next=type==='checkbox'?data.has(key):type==='number'?Number(data.get(key)):String(data.get(key)||'').trim();
        if(!options.newDeparture&&!isCopy&&String(next)===String(original))continue;
        if(key==='price')changed.amount_minor=Math.round(next*100);
        else if(key==='activities')changed.itinerary_json=JSON.stringify(next.split('\n').map(value=>value.trim()).filter(Boolean).map(activity=>({activity})));
        else changed[key]=next;
      }
      const copyFrom=data.get('copy_from')||(isCopy?record.id:undefined);
      if(options.newDeparture){
        changed.trip_id=options.plan.id;
        if(!copyFrom)changed.currency='COP';
      }
      if(!Object.keys(changed).length){closeModal();return;}
      const fingerprint=JSON.stringify({changed,copyFrom});
      if(fingerprint!==previousPayload){operation=crypto.randomUUID();previousPayload=fingerprint;}
      changed.id=isCopy?'PLAN-'+operation:options.newDeparture?'SAL-'+operation:record.id;
      try{
        const response=await TT_REMOTE.saveCatalog({id:operation,entity,record:changed,
          expected_version:isCopy||options.newDeparture?undefined:record.version,copy_from:copyFrom||undefined});
        if(response.packages)({packages,destinations}=response);
        closeModal();
        if(isCurrent()){
          if(packages)renderResults();else await refresh(true);
        }
        toast('Cambios guardados.');
      }catch(failure){
        const fallback='No pudimos guardar este cambio. Revisa los datos e inténtalo de nuevo.';
        error.textContent=failure.code==='VERSION_CONFLICT'?'Este registro cambió. Cierra el formulario y actualiza el catálogo.':
          ['VALIDATION_ERROR','CAPACITY_CONFLICT','INVENTORY_IN_USE'].includes(failure.code)?failure.message:fallback;
        error.hidden=false;submit.disabled=false;
      }
    };
  }

  window.TTAdminCatalog={render(container,heading){
    container.innerHTML=heading('','Destinos y planes','Organiza los paquetes, sus salidas y las tarifas de la agencia.',
      '<button class="secondary" id="refreshCatalog" type="button">Actualizar</button><button class="primary" id="newCatalogPlan" type="button" disabled>Nuevo plan</button>')+
      '<div class="toolbar catalog-toolbar"><label class="search-field"><input id="catalogSearch" type="search" placeholder="Buscar un destino o plan" aria-label="Buscar un destino o plan"></label><p id="catalogLoadStatus" role="status"></p></div><div id="catalogPlans" class="catalog-plans"></div>';
    root=container;
    const search=root.querySelector('#catalogSearch');
    search.value=query;
    search.oninput=()=>{query=search.value;renderResults();};
    root.querySelector('#refreshCatalog').onclick=()=>refresh(true);
    root.querySelector('#newCatalogPlan').onclick=()=>{
      const choices=cities();
      modal('Nuevo plan',
        `<form class="modal-form" id="catalogChooseTemplate"><label>Usar como punto de partida<select name="source">${choices.map(item=>`<option value="${esc(item.trip.id)}">${esc(item.trip.name)}</option>`).join('')}</select></label><button class="primary" type="submit">Continuar</button></form>`);
      document.querySelector('#catalogChooseTemplate').onsubmit=event=>{
        event.preventDefault();
        const item=choices.find(option=>option.trip.id===new FormData(event.currentTarget).get('source'));
        if(item)edit('trips',item.trip,{copy:true,title:'Nuevo plan',submit:'Crear plan'});
      };
    };
    root.querySelector('#catalogPlans').onclick=event=>{
      const action=event.target.closest('[data-catalog-action]');
      if(!action)return;
      const {catalogAction:entity,plan,departure,fare}=action.dataset;
      if(entity==='standalone-destination'){
        const destination=destinations.find(option=>option.id===plan);
        if(destination)edit('destinations',destination);
        return;
      }
      const item=cities().find(option=>option.trip.id===plan);
      if(!item)return;
      const dateRow=item.departures.find(row=>row.departure.id===departure);
      if(entity==='new-departure'){
        const templates=cities().flatMap(option=>option.departures).filter(row=>row.fares.length).map(row=>row.departure);
        const eligible=templates.filter(row=>row.trip_id===plan);
        edit('departures',eligible[0]||templates[0]||{origin:'',capacity:20},{title:'Nueva salida',submit:'Crear salida',newDeparture:true,plan:item.trip,templates:eligible.length?eligible:templates});
        return;
      }
      const record={trips:item.trip,destinations:item.destination,policies:item.policy,departures:dateRow?.departure,
        fares:dateRow?.fares.find(row=>row.id===fare)}[entity];
      if(record)edit(entity,record);
    };
    if(packages){renderResults();root.querySelector('#newCatalogPlan').disabled=!packages.length;}
    void refresh();
  }};
})();
