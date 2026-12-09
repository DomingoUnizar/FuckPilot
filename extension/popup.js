chrome.runtime.sendMessage({ type: 'status' }, (r) => {
  void chrome.runtime.lastError;
  const $ = (id) => document.getElementById(id);
  const ok = r && r.ok;
  const s = (r && r.stats) || {};
  $('daemon').textContent = ok ? r.base.replace('http://', '') : '未运行';
  const pill = $('pill');
  if (!ok) { pill.textContent = '未连接'; pill.className = 'pill warn'; }
  else if (!s.hasKey) { pill.textContent = '缺弹药'; pill.className = 'pill warn'; }
  else if (s.enabled) { pill.textContent = '监听中'; pill.className = 'pill on'; }
  else { pill.textContent = '已暂停'; pill.className = 'pill'; }
  $('count').textContent = String(s.roasts || 0);
  if (s.last) {
    const box = $('last');
    box.hidden = false;
    box.innerHTML = '<small>最新代骂</small>';
    box.appendChild(document.createTextNode(s.last));
  }
  if (ok) $('open').href = `${r.base}/`;
  else $('open').style.display = 'none';
});
