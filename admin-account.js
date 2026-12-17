(() => {
  'use strict';
  const login = document.querySelector('#loginForm');
  if (!login) return;
  const accessKey='tt:admin-temporary-access';
  const access=new URLSearchParams(location.hash.slice(1)).get('access');
  if(access&&/^[-_\w]{43}$/.test(access)){
    sessionStorage.setItem(accessKey,access);
    history.replaceState(null,'',location.pathname+location.search);
    login.elements.username.value='admin';
  }
  const linkKey={reset:'tt:admin-reset-token',setup:'tt:admin-setup-token'};
  let link=readLink()||['setup','reset'].map(mode=>({mode,token:sessionStorage.getItem(linkKey[mode])})).find(entry=>entry.token);
  function readLink() {
    const fragment=new URLSearchParams(location.hash.slice(1));
    for(const mode of ['setup','reset']){
      const token=fragment.get(mode);
      if(!token)continue;
      clearLink();
      sessionStorage.setItem(linkKey[mode],token);
      history.replaceState(null,'',location.pathname+location.search);
      return {mode,token};
    }
  }
  function clearLink(){
    Object.values(linkKey).forEach(key=>sessionStorage.removeItem(key));
  }
  function init(request) {
    let ownerSetup = false;
    const success = document.createElement('p');
    success.className = 'account-success';
    success.setAttribute('role','status');
    success.hidden = true;
    document.querySelector('#loginError').before(success);
    const form = document.createElement('form');
    form.className = 'login-card account-recovery';
    form.hidden = true;
    login.after(form);
    function showLogin(message='',username='') {
      form.reset();
      form.hidden = true;
      login.hidden = false;
      login.reset();
      document.querySelector('#loginError').hidden = true;
      link=undefined;clearLink();
      if(username)login.elements.username.value=username;
      success.textContent=message;
      success.hidden=!message;
      login.querySelector('input').focus();
    }
    const setupLink=document.createElement('button');
    setupLink.type='button';
    setupLink.className='secondary';
    setupLink.textContent='Crear jefe';
    setupLink.hidden=true;
    document.querySelector('#loginError').before(setupLink);
    setupLink.onclick=()=>open('activate');
    function setSetup(required) {
      ownerSetup=required===true;
      setupLink.hidden=!ownerSetup;
      login.querySelector('[type=submit]').hidden=ownerSetup;
      document.querySelector('#loginHelp').hidden=ownerSetup;
      for(const field of login.elements)if(field.tagName==='INPUT')field.closest('label').hidden=ownerSetup;
      login.querySelector(':scope > p').textContent=ownerSetup?'Crea al jefe para habilitar el acceso a la agencia.':'Ingresa con tu correo o usuario y tu contraseña.';
    }
    function open(mode) {
      const setup=mode==='setup';
      const change=setup||mode==='reset';
      const activation=mode==='activate';
      const token=link?.token;
      const title=setup||activation?'Crear jefe':change?'Nueva contraseña':'Recupera tu acceso';
      const emailField='<label>Correo electrónico<input type="email" autocomplete="username" name="email" placeholder="tu@correo.com" required maxlength="180"></label>';
      const passwordFields='<label>'+ (setup?'Contraseña':'Nueva contraseña') +'<input autocomplete="new-password" name="password" type="password" required minlength="12" maxlength="256"></label><label>Repite la contraseña<input name="confirm" autocomplete="new-password" type="password" required maxlength="256"></label>';
      const submitText=setup?'Crear jefe':change?'Guardar contraseña':'Enviar enlace';
      login.hidden = true;
      form.hidden = false;
      form.innerHTML = '<span class="login-symbol">'+TT.icon('shield-check')+'</span>'+
        '<span class="eyebrow">TURISMO TROPICAL · ACCESO</span><h2>'+title+'</h2>'+
        (activation?'<p>Abre el enlace privado de activación para escribir el correo y la contraseña del jefe.</p>':
          (change?(setup?'<p>Usarás este correo para iniciar sesión y recuperar tu acceso.</p>'+emailField:'')+
          '<p>Elige una contraseña única de al menos 12 caracteres.</p>'+passwordFields:
          '<p>Escribe el correo que vinculaste a tu cuenta de administrador.</p><label>Correo de recuperación<input type="email" autocomplete="email" name="email" placeholder="tu@correo.com" required maxlength="180"></label>')+
          '<p role="status" hidden></p><button type="submit" class="primary login-submit">'+submitText+'</button>')+
        '<button type="button" class="text-link account-back">Volver al acceso</button>';
      const back=form.querySelector('.account-back');
      back.onclick=()=>showLogin();
      form.onsubmit=null;
      form.oninput=null;
      form.onchange=null;
      form.noValidate=change;
      if(activation){back.focus();return;}
      const submit=form.querySelector('[type=submit]');
      let busy=false;
      if(change){
        const password=form.elements.password,confirm=form.elements.confirm;
        const feedback=document.createElement('p');
        feedback.className='password-feedback';
        feedback.id='passwordMatch'; feedback.setAttribute('aria-live','polite');
        password.setAttribute('aria-describedby',feedback.id);
        confirm.setAttribute('aria-describedby',feedback.id);
        for(const field of [password,confirm]){
          const wrapper=document.createElement('span');
          wrapper.className='password-entry';field.after(wrapper);wrapper.append(field);
          const toggle=document.createElement('button');toggle.type='button';toggle.className='icon-button';
          function eye(){
            const visible=field.type==='text';
            toggle.setAttribute('aria-label',(visible?'Ocultar ':'Mostrar ')+(field===password?'contraseña':'confirmación'));
            toggle.setAttribute('aria-pressed',String(visible));toggle.innerHTML=TT.icon(visible?'eye-off':'eye');
          }
          toggle.onclick=()=>{field.type=field.type==='text'?'password':'text';eye();};eye();wrapper.append(toggle);
        }
        confirm.closest('label').after(feedback);
        function validate(){
          const matches=password.value===confirm.value;
          const long=password.value.length>=12;
          feedback.textContent=!password.value&&!confirm.value?'':!long?'Escribe al menos 12 caracteres.':!confirm.value?'Repite la contraseña para confirmarla.':matches?'Las contraseñas coinciden.':'Las contraseñas no coinciden.';
          feedback.dataset.valid=String(matches&&long);
          confirm.setCustomValidity(confirm.value&&!matches?'Las contraseñas no coinciden.':'');
          submit.disabled=busy||!(matches&&long);
          confirm.setAttribute('aria-invalid',String(!!confirm.value&&!matches));
          return matches&&long;
        }
        form.oninput=validate;form.onchange=validate;validate();
      }
      form.querySelector('input').focus();
      form.onsubmit = async event => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form));
        const status = form.querySelector('[role=status]');
        if(busy||!form.reportValidity())return;
        busy=true;
        submit.disabled = true;
        status.hidden = false;
        status.textContent = 'Un momento…';
        try {
          if (change) {
            const result=await request('/api/admin/'+mode,{token,password:values.password,confirm:values.confirm,...(setup?{email:values.email}:{})});
            if(result?.changed!==true)throw Error('No pudimos comprobar el cambio. Intenta de nuevo.');
            sessionStorage.removeItem('tt:demo-session');
            localStorage.removeItem('turismo-tropical:admin:v1');
            localStorage.removeItem('tt:admin-scope');
            window.TT_REMOTE?.afterPasswordChange();
            setSetup(false);
            showLogin(setup?'El jefe se creó correctamente. Ya puedes iniciar sesión.':'La contraseña se cambió correctamente. Ya puedes iniciar sesión.',result.username);
            return;
          }
          await request('/api/admin/forgot',{email:values.email});
          status.textContent = 'Si el correo está vinculado, recibirás un enlace válido por 15 minutos. Revisa también tu carpeta de correo no deseado.';
          submit.hidden = true;
        } catch (error) {
          status.textContent = error.message;
          if(change && error.code==='LINK_INVALID'){
            const retry=document.createElement('button');retry.type='button';retry.className='text-link';
            retry.textContent=setup||ownerSetup?'Ver cómo activar':'Solicitar otro enlace';
            retry.onclick=()=>{link=undefined;clearLink();open(setup||ownerSetup?'activate':'forgot');};
            status.append(' ',retry);
          }
        }
        finally {
          busy=false;
          if(change&&form.contains(submit))form.oninput?.();else submit.disabled=false;
        }
      };
    }
    document.querySelector('#loginHelp').onclick=()=>open('forgot');
    window.addEventListener('hashchange',()=>{
      const fresh=readLink();
      if(fresh){link=fresh;TTAdmin.setAuth(false);open(link.mode);}
    });
    if(link){TTAdmin.setAuth(false);open(link.mode);}
    if (new URLSearchParams(location.search).has('updated')) {
      history.replaceState(null,'',location.pathname);
      showLogin('Contraseña actualizada. Ya puedes iniciar sesión.');
    }
    window.TTAccount.setSetup=setSetup;
  }
  function mountSettings() {
    const form = document.createElement('form');
    form.className = 'panel settings-form recovery-settings';
    form.innerHTML = '<h2>Recuperación de acceso</h2><p>Solo esta dirección recibirá enlaces para cambiar la contraseña del administrador.</p>'+
      '<label>Correo del administrador<input type="email" autocomplete="email" name="email" required maxlength="180"></label>'+
      '<label>Contraseña actual<input type="password" autocomplete="current-password" name="password" required maxlength="256"></label>'+
      '<button class="primary" type="submit">Vincular correo</button><p role="status"></p>';
    form.elements.email.value = TT_REMOTE.recoveryEmail;
    form.onsubmit = async event => {
      event.preventDefault();
      const button=form.querySelector('button'), status=form.querySelector('[role=status]');
      button.disabled=true;
      try {
        await TT_REMOTE.saveRecovery(Object.fromEntries(new FormData(form)));
        status.textContent='Correo de recuperación actualizado.';
      } catch(error) {status.textContent=error.message;}
      finally {form.elements.password.value='';button.disabled=false;}
    };
    document.querySelector('.settings-grid aside')?.prepend(form);
  }
  window.TTAccount = {init,mountSettings,get resetting(){return !!link;}};
})();
