(() => {
  'use strict';
  const login = document.querySelector('#loginForm');
  if (!login) return;
  let resetToken = new URLSearchParams(location.hash.slice(1)).get('reset') || '';
  if (resetToken) history.replaceState(null,'',location.pathname);
  function init(request) {
    const form = document.createElement('form');
    form.className = 'login-card account-recovery';
    form.hidden = true;
    login.after(form);
    function showLogin() {
      form.reset();
      form.hidden = true;
      login.hidden = false;
      login.reset();
      document.querySelector('#loginError').hidden = true;
      resetToken = '';
      login.querySelector('input').focus();
    }
    function open() {
      const change = !!resetToken;
      login.hidden = true;
      form.hidden = false;
      form.innerHTML = '<span class="login-symbol">'+TT.icon('shield-check')+'</span>'+
        '<span class="eyebrow">TURISMO TROPICAL · ACCESO</span><h2>'+(change?'Nueva contraseña':'Recupera tu acceso')+'</h2>'+
        (change?'<p>Elige una contraseña única de al menos 12 caracteres.</p><label>Nueva contraseña<input autocomplete="new-password" name="password" type="password" required minlength="12" maxlength="256"></label><label>Repítela<input name="confirm" autocomplete="new-password" type="password" required maxlength="256"></label>':
        '<p>Escribe el correo que vinculaste a tu cuenta de administrador.</p><label>Correo de recuperación<input type="email" autocomplete="email" name="email" placeholder="tu@correo.com" required maxlength="180"></label>')+
        '<p role="status" hidden></p><button type="submit" class="primary login-submit">'+(change?'Guardar contraseña':'Enviar enlace')+'</button>'+
        '<button type="button" class="text-link account-back">Volver al inicio de sesión</button>';
      form.querySelector('.account-back').onclick = showLogin;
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
            await request('/api/admin/reset',{token:resetToken,password:values.password});
            sessionStorage.removeItem('tt:demo-session');
            localStorage.removeItem('turismo-tropical:admin:v1');
            localStorage.removeItem('tt:admin-scope');
            location.replace(location.pathname+'?updated=1');
            return;
          }
          await request('/api/admin/forgot',{email:values.email});
          status.textContent = 'Si el correo está vinculado, recibirás un enlace válido por 15 minutos. Revisa también tu carpeta de correo no deseado.';
          submit.hidden = true;
        } catch (error) {status.textContent = error.message;}
        finally {submit.disabled = false;}
      };
    }
    document.querySelector('#loginHelp').onclick = open;
    if (resetToken) {TTAdmin.setAuth(false);open();}
    if (new URLSearchParams(location.search).has('updated')) {
      history.replaceState(null,'',location.pathname);
      TT.toast('Contraseña actualizada. Ya puedes iniciar sesión.');
    }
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
