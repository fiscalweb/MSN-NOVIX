(() => {
const cfg = window.NOVIX_CONFIG || {};
const $ = id => document.getElementById(id);
const authView=$('authView'), appView=$('appView'), setupWarning=$('setupWarning');
let sb=null, me=null, activeFriend=null, messageChannel=null, refreshTimer=null;
const colors=['#7655d9','#e75b9b','#20a6a8','#e39b38','#4d83d8','#7dba56'];
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function toast(t){$('toast').textContent=t;$('toast').style.display='block';setTimeout(()=>$('toast').style.display='none',3200)}
function avatar(name,color){return `<div class="avatar" style="background:${esc(color||colors[0])}">☺</div>`}
function statusText(s){return ({online:'🟢 Disponível',busy:'🔴 Ocupado',away:'🟡 Ausente',invisible:'⚪ Invisível'})[s]||'⚪ Offline'}
function setMsg(id,t){$(id).textContent=t||''}
function ready(){return cfg.supabaseUrl && cfg.supabasePublishableKey && !cfg.supabasePublishableKey.includes('COLE_')}
if(!ready()){setupWarning.classList.remove('hidden');$('signup').disabled=true;$('signin').disabled=true;return}
sb=window.supabase.createClient(cfg.supabaseUrl,cfg.supabasePublishableKey);
$('connection').textContent='Conectado ao serviço';
$('signup').onclick=async()=>{
 const email=$('email').value.trim(), password=$('password').value, name=$('displayName').value.trim();
 if(!name||!email||password.length<6){setMsg('authMessage','Informe nome, e-mail e senha de pelo menos 6 caracteres.');return}
 const {data,error}=await sb.auth.signUp({email,password,options:{data:{display_name:name}}});
 if(error){setMsg('authMessage',error.message);return}
 setMsg('authMessage',data.session?'Conta criada! Entrando...':'Conta criada. Confira seu e-mail para confirmar o cadastro.');
 if(data.session) await boot(data.session.user);
};
$('signin').onclick=async()=>{
 const {data,error}=await sb.auth.signInWithPassword({email:$('email').value.trim(),password:$('password').value});
 if(error){setMsg('authMessage',error.message);return} await boot(data.user);
};
$('logout').onclick=async()=>{await sb.auth.signOut();location.reload()};
sb.auth.getSession().then(({data})=>{if(data.session)boot(data.session.user)});
sb.auth.onAuthStateChange((event,session)=>{if(event==='SIGNED_OUT'){me=null;appView.classList.add('hidden');authView.classList.remove('hidden')}});
async function boot(user){
 me=user;authView.classList.add('hidden');appView.classList.remove('hidden');$('logout').classList.remove('hidden');
 $('myEmail').textContent=user.email||'';
 await ensureProfile(); await loadMe(); await loadRequests(); await loadFriends();
 $('myStatus').onchange=async()=>{const {error}=await sb.from('profiles').update({status:$('myStatus').value}).eq('id',me.id);if(error)toast(error.message)};
 $('addFriend').onclick=sendRequest;
 $('sendForm').onsubmit=sendMessage;
 if(refreshTimer)clearInterval(refreshTimer);
 refreshTimer=setInterval(()=>{loadRequests();loadFriends();if(activeFriend)loadMessages()},12000);
}
async function ensureProfile(){
 const {data}=await sb.from('profiles').select('id').eq('id',me.id).maybeSingle();
 if(!data){const {error}=await sb.from('profiles').insert({id:me.id,display_name:me.user_metadata?.display_name||me.email.split('@')[0]});if(error)toast(error.message)}
}
async function loadMe(){
 const {data,error}=await sb.from('profiles').select('*').eq('id',me.id).maybeSingle();
 if(error){toast('Não foi possível ler seu perfil: '+error.message);return}
 const name=data?.display_name||me.email.split('@')[0];
 $('myName').textContent=name;$('myAvatar').style.background=data?.avatar_color||colors[0];$('myStatus').value=data?.status||'online';
}
async function loadRequests(){
 const {data,error}=await sb.from('friend_requests').select('*').eq('receiver_id',me.id).eq('status','pending').order('created_at',{ascending:false});
 if(error){setMsg('friendMessage',error.message);return}
 const ids=(data||[]).map(x=>x.sender_id);
 let profiles=[];
 if(ids.length){const r=await sb.from('profiles').select('id,display_name,avatar_color,status').in('id',ids);profiles=r.data||[]}
 $('requests').innerHTML=profiles.length?profiles.map(p=>`<div class="person">${avatar(p.display_name,p.avatar_color)}<div><b>${esc(p.display_name)}</b><small>Quer adicionar você</small></div><button data-accept="${p.id}">Aceitar</button></div>`).join(''):'<span class="empty">Nenhuma solicitação.</span>';
 $('requests').querySelectorAll('[data-accept]').forEach(b=>b.onclick=()=>acceptRequest(b.dataset.accept));
}
async function acceptRequest(sender){
 const {data,error}=await sb.from('friend_requests').select('id').eq('sender_id',sender).eq('receiver_id',me.id).eq('status','pending').maybeSingle();
 if(error||!data){toast(error?.message||'Solicitação não encontrada.');return}
 const r=await sb.from('friend_requests').update({status:'accepted'}).eq('id',data.id);
 if(r.error){toast(r.error.message);return}toast('Amizade adicionada!');await loadRequests();await loadFriends();
}
async function loadFriends(){
 const {data,error}=await sb.from('friendships').select('friend_id').eq('user_id',me.id);
 if(error){setMsg('friendMessage',error.message);return}
 const ids=(data||[]).map(x=>x.friend_id);let profiles=[];
 if(ids.length){const r=await sb.from('profiles').select('id,display_name,avatar_color,status').in('id',ids);profiles=r.data||[]}
 $('friends').innerHTML=profiles.length?profiles.map(p=>`<div class="person ${activeFriend?.id===p.id?'active':''}" data-friend="${p.id}">${avatar(p.display_name,p.avatar_color)}<div><b>${esc(p.display_name)}</b><small>${statusText(p.status)}</small></div></div>`).join(''):'<span class="empty">Seus contatos aparecerão aqui.</span>';
 $('friends').querySelectorAll('[data-friend]').forEach(el=>el.onclick=()=>openChat(profiles.find(p=>p.id===el.dataset.friend)));
}
async function sendRequest(){
 const name=$('friendName').value.trim();if(!name){setMsg('friendMessage','Digite o nome de exibição exato do amigo.');return}
 const {data,error}=await sb.from('profiles').select('id,display_name').ilike('display_name',name).limit(2);
 if(error){setMsg('friendMessage',error.message);return}
 const target=(data||[]).find(p=>p.id!==me.id);
 if(!target){setMsg('friendMessage','Não encontrei esse nome. Peça ao amigo o nome de exibição exato.');return}
 const {error:e}=await sb.from('friend_requests').insert({sender_id:me.id,receiver_id:target.id});
 if(e){setMsg('friendMessage',e.code==='23505'?'Já existe uma solicitação entre essas contas.':e.message);return}
 $('friendName').value='';setMsg('friendMessage','Convite enviado!');toast('Solicitação enviada.');
}
async function openChat(friend){
 activeFriend=friend;await loadFriends();
 $('chatHeader').innerHTML=`${avatar(friend.display_name,friend.avatar_color)}<div><b>${esc(friend.display_name)}</b><small>${statusText(friend.status)}</small></div>`;
 $('messageInput').disabled=false;$('sendButton').disabled=false;
 if(messageChannel)await sb.removeChannel(messageChannel);
 messageChannel=sb.channel('novix-messages-'+me.id+'-'+friend.id).on('postgres_changes',{event:'INSERT',schema:'public',table:'messages'},payload=>{
  const m=payload.new;if((m.sender_id===me.id&&m.receiver_id===friend.id)||(m.sender_id===friend.id&&m.receiver_id===me.id))loadMessages();
 }).subscribe();
 await loadMessages();$('messageInput').focus();
}
async function loadMessages(){
 if(!activeFriend)return;
 const f=activeFriend.id;
 const {data,error}=await sb.from('messages').select('*').or(`and(sender_id.eq.${me.id},receiver_id.eq.${f}),and(sender_id.eq.${f},receiver_id.eq.${me.id})`).order('created_at',{ascending:true}).limit(250);
 if(error){$('chatMessages').innerHTML=`<p class="message">${esc(error.message)}</p>`;return}
 $('chatMessages').innerHTML=(data||[]).map(m=>`<div class="bubble-row ${m.sender_id===me.id?'mine':''}"><div class="bubble">${esc(m.content)}<time>${new Date(m.created_at).toLocaleString('pt-BR')}</time></div></div>`).join('')||'<div class="welcome"><p>Esta conversa está começando. Diga oi! 👋</p></div>';
 $('chatMessages').scrollTop=$('chatMessages').scrollHeight;
}
async function sendMessage(e){
 e.preventDefault();if(!activeFriend)return;
 const content=$('messageInput').value.trim();if(!content)return;
 $('sendButton').disabled=true;
 const {error}=await sb.from('messages').insert({sender_id:me.id,receiver_id:activeFriend.id,content});
 $('sendButton').disabled=false;
 if(error){toast('Não foi possível enviar: '+error.message);return}
 $('messageInput').value='';await loadMessages();
}
})();
