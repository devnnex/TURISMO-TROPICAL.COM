(() => {
  'use strict';
  const login = document.querySelector('#loginForm');
  if (!login) return;
  const resetStorageKey = 'tt:admin-reset-token';
  let resetToken = new URLSearchParams(location.hash.slice(1)).get('reset') || sessionStorage.getItem(resetStorageKey) || '';
  if (resetToken) {
    sessionStorage.setItem(resetStorageKey, resetToken);
    history.replaceState(null, '', location.pathname + location.search);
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
      resetToken = ''; sessionStorage.removeItem(resetStorageKey); history.replaceState(null,'',location.pathname + location.search);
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
    setupLink.onclick=()=>open();
    function setSetup(required) {
      const changed=ownerSetup!==(required===true);
      ownerSetup=required===true;
      setupLink.hidden=!ownerSetup;
      login.querySelector('[type=submit]').hidden=ownerSetup;
      document.querySelector('#loginHelp').hidden=ownerSetup;
      if(resetToken&&changed)open();
    }
    function open() {
      const change = !!resetToken;
      login.hidden = true;
      form.hidden = false;
      form.innerHTML = '<span class="login-symbol">'+TT.icon('shield-check')+'</span>'+
        '<span class="eyebrow">TURISMO TROPICAL · ACCESO</span><h2>'+(ownerSetup?'Crear jefe':change?'Nueva contraseña':'Recupera tu acceso')+'</h2>'+
        (change&&ownerSetup?'<label>Usuario nuevo<input name="username" autocomplete="username" pattern="[A-Za-z0-9][A-Za-z0-9._-]{2,39}" required maxlength="40"></label>':'')+
        (change?'<p>Elige una contraseña única de al menos 12 caracteres.</p><label>Nueva contraseña<input autocomplete="new-password" name="password" type="password" required minlength="12" maxlength="256"></label><label>Repítela<input name="confirm" autocomplete="new-password" type="password" required maxlength="256"></label>':
        '<p>Escribe el correo que vinculaste a tu cuenta de administrador.</p><label>Correo de recuperación<input type="email" autocomplete="email" name="email" placeholder="tu@correo.com" required maxlength="180"></label>')+
        '<p role="status" hidden></p><button type="submit" class="primary login-submit">'+(change?(ownerSetup?'Crear jefe':'Guardar contraseña'):'Enviar enlace')+'</button>'+
        '<button type="button" class="text-link account-back">Volver al inicio de sesión</button>';
      if(change){
        const password=form.elements.password,confirm=form.elements.confirm;
        const feedback=document.createElement('p');
        feedback.className='password-feedback';
        feedback.id='passwordMatch'; feedback.setAttribute('aria-live','polite');
        password.setAttribute('aria-describedby',feedback.id);
        confirm.setAttribute('aria-describedby',feedback.id);
        form.noValidate=true;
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
          form.querySelector('[type=submit]').disabled=!(matches&&long);
          confirm.setAttribute('aria-invalid',String(!!confirm.value&&!matches));
          return matches&&long;
        }
        form.oninput=validate;form.onchange=validate;validate();
      }else {form.noValidate=false;form.oninput=null;form.onchange=null;}
      form.querySelector('.account-back').onclick = ()=>showLogin();
      form.querySelector('input').focus();
      form.onsubmit = async event => {
        event.preventDefault();
        const values = Object.fromEntries(new FormData(form));
        const status = form.querySelector('[role=status]');
        const submit = form.querySelector('[type=submit]');
        submit.disabled = true;
        status.hidden = false;
        status.textContent = 'Un momento…';
        try {
          if (change) {
            if (values.password !== values.confirm) throw Error('Las contraseñas no coinciden.');
            if(!form.reportValidity())return;
            const result=await request('/api/admin/reset',{token:resetToken,password:values.password,confirm:values.confirm,username:values.username});
            if(result?.changed!==true)throw Error('No pudimos comprobar el cambio. Intenta de nuevo.');
            sessionStorage.removeItem(resetStorageKey);
            sessionStorage.removeItem('tt:demo-session');
            localStorage.removeItem('turismo-tropical:admin:v1');
            localStorage.removeItem('tt:admin-scope');
            window.TT_REMOTE?.afterPasswordChange();
            resetToken='';
            setSetup(false);
            showLogin(result.created?'El jefe se creó correctamente. Ya puedes iniciar sesión.':'La contraseña se cambió correctamente. Ya puedes iniciar sesión.',result.username);
            return;
          }
          await request('/api/admin/forgot',{email:values.email});
          status.textContent = 'Si el correo está vinculado, recibirás un enlace válido por 15 minutos. Revisa también tu carpeta de correo no deseado.';
          submit.hidden = true;
        } catch (error) {
          status.textContent = error.message;
          if(change && /venció|usó/.test(error.message)){
            const retry=document.createElement('button');retry.type='button';retry.className='text-link';
            retry.textContent='Solicitar otro enlace'; retry.onclick=()=>{resetToken='';sessionStorage.removeItem(resetStorageKey);history.replaceState(null,'',location.pathname + location.search);open();};
            status.append(' ',retry);
          }
        }
        finally {if(change)form.oninput?.();else submit.disabled = false;}
      };
    }
    document.querySelector('#loginHelp').onclick = open;
    window.addEventListener('hashchange',()=>{const fresh=new URLSearchParams(location.hash.slice(1)).get('reset');if(fresh){resetToken=fresh;sessionStorage.setItem(resetStorageKey,fresh);history.replaceState(null,'',location.pathname + location.search);TTAdmin.setAuth(false);open();}});
    if (resetToken) {TTAdmin.setAuth(false);open();}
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
  window.TTAccount = {init,mountSettings,get resetting(){return !!resetToken;}};
})();
