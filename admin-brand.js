(() => {
  'use strict';
  const {esc,icon,read,update,toast,applyBrand}=TT;
  const defaultLogo='assets/brand-mark.svg';
  const logoTypes=['image/png','image/jpeg','image/webp'];

  function readFile(file){
    return new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(String(reader.result));
      reader.onerror=()=>reject(Error('No pudimos abrir la imagen. Elige otro archivo.'));
      reader.readAsDataURL(file);
    });
  }

  async function prepareLogo(file,remote){
    if(!logoTypes.includes(file.type)||file.size>8*1024*1024)
      throw Error('Elige un archivo PNG, JPG o WebP de hasta 8 MB.');
    const source=await readFile(file);
    if(!remote)return source;
    const image=new Image();
    image.src=source;
    await image.decode();
    const canvas=document.createElement('canvas');
    const ratio=Math.min(1,448/Math.max(image.naturalWidth,image.naturalHeight));
    canvas.width=Math.max(1,Math.round(image.naturalWidth*ratio));
    canvas.height=Math.max(1,Math.round(image.naturalHeight*ratio));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    for(const quality of [0.86,0.74,0.58]){
      const result=canvas.toDataURL('image/webp',quality);
      if(result.length<178000)return result;
    }
    throw Error('El logo tiene demasiado detalle. Prueba con una imagen de menor tamaño.');
  }

  window.TTAdminBrand={render(container,heading){
    const brand=read().brand,remote=window.TT_REMOTE?.role==='admin';
    container.innerHTML=heading('','Marca y ajustes','Personaliza la identidad que ven tus viajeros.')+
      `<div class="settings-grid brand-studio"><section class="panel brand-editor">
        <form class="settings-form" id="brandForm">
          <h2>Identidad de la agencia</h2>
          <div class="brand-fields">
            <label>Nombre de la agencia<input name="name" required maxlength="55" value="${esc(brand.name)}"></label>
            <label>Lema<input name="tagline" required maxlength="85" value="${esc(brand.tagline)}"></label>
          </div>
          <div><label for="brandLogo">Logo de la agencia</label>
            <label class="brand-drop" id="brandDrop" for="brandLogo">
              <img id="logoPreview" src="${esc(brand.logo||defaultLogo)}" alt="Logo actual">
              <span><strong id="logoAction">Elegir o arrastrar una imagen</strong><small id="logoFormat">PNG, JPG o WebP · Hasta 8 MB</small></span>
              ${icon('upload')}
              <input class="brand-file" type="file" accept="image/png,image/jpeg,image/webp" id="brandLogo" aria-label="Subir logo de la agencia">
            </label>
            <button class="text-link" type="button" id="restoreLogo">Usar logo original</button>
          </div>
          <label>Color principal<span class="color-input brand-color-control">
            <input name="color" type="color" value="${esc(brand.color)}" aria-label="Color principal"><span id="colorValue">${esc(brand.color.toUpperCase())}</span>
          </span></label>
          <p class="form-error" id="brandError" role="alert" hidden></p>
          <div class="brand-save"><button class="primary" type="submit">${icon('check')} Guardar identidad</button></div>
        </form>
      </section>
      <aside class="brand-preview-column"><div class="brand-preview brand-studio-preview" id="brandStudioPreview">
        <p class="brand-preview-caption">Vista previa</p>
        <div class="brand-preview-lockup"><img id="previewLogo" src="${esc(brand.logo||defaultLogo)}" width="58" height="58" alt="">
          <div><strong id="previewName">${esc(brand.name)}</strong><span id="previewTagline">${esc(brand.tagline.toUpperCase())}</span></div></div>
        <div class="brand-preview-example"><p>Tu próximo viaje empieza aquí.</p><span>${icon('arrow-right')} Explorar viajes</span></div>
      </div>
      ${remote?'':'<div class="info-card"><strong>Demostración</strong><p>Restaura la identidad y los datos de ejemplo de este navegador.</p><button class="text-link" id="resetDemo">Restaurar datos iniciales</button></div>'}
      </aside></div>`;
    if(remote)window.TTAccount?.mountSettings();
    const get=id=>container.querySelector('#'+id);
    const form=get('brandForm'),picker=get('brandLogo'),drop=get('brandDrop'),error=get('brandError'),save=form.querySelector('[type=submit]');
    let logo=brand.logo||'',generation=0,preparing=false,saving=false;
    const showError=message=>{error.hidden=!message;error.textContent=message;};
    const draw=color=>{
      get('previewName').textContent=form.elements.name.value;
      get('previewTagline').textContent=form.elements.tagline.value.toUpperCase();
      get('colorValue').textContent=color.toUpperCase();
      get('brandStudioPreview').style.setProperty('--preview-brand',color);
    };
    const drawLogo=text=>{
      get('logoPreview').src=logo||defaultLogo;get('previewLogo').src=logo||defaultLogo;
      get('logoAction').textContent=text;
    };
    form.oninput=()=>draw(form.elements.color.value);
    draw(brand.color);
    async function choose(file){
      if(!file)return;
      const attempt=++generation;
      preparing=true;save.disabled=true;showError('');
      try{
        const prepared=await prepareLogo(file,remote);
        if(attempt===generation&&form.isConnected){logo=prepared;drawLogo(file.name);}
      }catch(failure){
        if(attempt===generation)showError(failure.message||'No pudimos abrir la imagen.');
      }finally{
        if(attempt===generation){preparing=false;save.disabled=saving;}
      }
    }
    picker.onchange=()=>choose(picker.files[0]);
    drop.ondragover=event=>{event.preventDefault();drop.dataset.dragging='true';};
    drop.ondragleave=()=>delete drop.dataset.dragging;
    drop.ondrop=event=>{event.preventDefault();delete drop.dataset.dragging;void choose(event.dataTransfer.files[0]);};
    get('restoreLogo').onclick=()=>{
      generation++;preparing=false;picker.value='';logo='';drawLogo('Elegir o arrastrar una imagen');showError('');save.disabled=saving;
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      if(preparing||saving)return;
      const {name,tagline,color}=Object.fromEntries(new FormData(form));
      if(!name.trim()||!tagline.trim()){showError('Completa el nombre y el lema.');return;}
      const updated={name:name.trim(),tagline:tagline.trim(),color,logo};
      saving=true;save.disabled=true;showError('');
      try{
        if(remote)await TT_REMOTE.saveBrand(updated);
        else {update(data=>{data.brand=updated;});applyBrand();}
        toast('Identidad de la agencia guardada.');
      }catch(failure){showError(failure.code?failure.message:'No pudimos guardar la identidad. Inténtalo nuevamente.');}
      finally{saving=false;save.disabled=preparing;}
    };
    const restore=get('resetDemo');
    if(restore)restore.onclick=()=>TT.confirm('Restaurar los datos iniciales','Se borrarán las conversaciones de demostración de este navegador.',()=>{
      TT.write(TT.seed());TT.applyBrand();TTAdmin.refresh();toast('Demostración restaurada.');
    },'Restaurar demostración');
  }};
})();
