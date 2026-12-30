const $ = (id) => document.getElementById(id);
let lang = navigator.language.startsWith('zh') ? 0 : 1;
let site,
  mode = 'manual',
  data,
  busy = false,
  receiptTimer,
  lastFocus;
const names = {
  zhihu: '知乎',
  xiaohongshu: '小红书',
  bilibili: '哔哩哔哩',
  douyin: '抖音',
  weibo: '微博',
  rednote: 'Rednote',
};
const translations = {
  title: ['本人验收', 'Owner review'],
  export: ['导出报告', 'Export'],
  manual: ['匿名浏览', 'Signed out'],
  'signed-in': ['授权登录', 'Signed in'],
  gate: ['查看发行条件', 'Release checks'],
  info: ['说明与发行条件', 'Help and release checks'],
  detailTitle: ['发行条件', 'Release checks'],
  issueTitle: ['尚需完成', 'Outstanding work'],
  tech: ['版本、构建和本地路径', 'Version, builds and files'],
  close: ['关闭', 'Close'],
  auto: ['独立自动观察', 'Independent observations'],
  probe: ['自动检查', 'Run checks'],
  open: ['打开测试页', 'Open test pages'],
  urlTitle: ['查看测试地址', 'View test addresses'],
  legend: ['请逐项完成并核对', 'Complete and confirm each action'],
  retry: ['重试', 'Retry'],
  pass: ['本人确认通过', 'Confirm as owner'],
  fail: ['未通过', 'Fail'],
  skip: ['跳过', 'Skip'],
  authorized: [
    '本人已获授权使用该账号，登录和退出均由本人完成',
    'I am authorized to use this account and will sign in and out myself.',
  ],
  anonymous: ['公开内容可读可操作', 'Public content is usable'],
  scroll: ['滚动与焦点正常', 'Scrolling and focus work'],
  search: ['搜索可以使用', 'Search works'],
  detail: ['详情可正常打开', 'Details open'],
  keyboard: ['键盘操作和焦点正常', 'Keyboard and focus work'],
  restore: ['返回与位置恢复正常', 'Back and position recovery work'],
  restriction: ['真实访问限制保留', 'Access checks remain intact'],
  nativeLogin: ['原生登录入口正常', 'Native sign-in works'],
  playback: ['播放与主动暂停正常', 'Playback and manual pause work'],
  swap: ['切换作品正常', 'Switching works'],
  fullscreen: ['全屏及 Esc 退出正常', 'Fullscreen and Escape work'],
  preferences: ['音量、静音和倍速保留', 'Volume, mute and speed persist'],
  sessionRetained: ['页面切换后会话仍有效', 'Session survives navigation'],
  noCredentialAccess: ['已核实无凭据读取或导出', 'No credential access or export'],
  logout: ['本人已正常退出账号', 'I signed out successfully'],
  PASS: ['已确认', 'Confirmed'],
  FAIL: ['未通过', 'Failed'],
  SKIP: ['已跳过', 'Skipped'],
  expired: ['证据已过期，请重测', 'Expired. Retest this step.'],
  todo: ['待核验', 'Pending'],
  about: [
    '手动测试和自动检查使用独立的临时配置。登录仅在本人打开的浏览器中进行。工作台不读取账号页面或凭据。结果绑定当前主线和构建，有效期七天。',
    'Checks and human review use separate temporary profiles. Sign in only in your test browser. The workbench does not inspect your account or credentials. Results are bound to this commit and build for seven days.',
  ],
  update: ['刷新', 'Refresh'],
  prepare: ['生成验收清单', 'Prepare manifest'],
  checkReceipt: ['核验回执', 'Check receipt'],
  stable: ['至少一个经人工核定的 Stable 站点', 'At least one reviewed Stable site'],
  main: ['需要干净的最新主线构建', 'A clean current main build is required'],
  archive: ['尚未封存完整附件', 'Archive set missing'],
  sites: ['站点健康检查仍有阻断', 'Site checks are blocked'],
  pending: ['长测尚未结束', 'Soak running'],
  missing: ['仍缺少记录', 'Missing report'],
  invalid: ['证据无效或已过期', 'Invalid or expired evidence'],
  mismatch: ['证据与构建不匹配', 'Different build'],
  unconfirmed: ['请先完成全部检查，再由本人确认。', 'Complete all checks before confirming.'],
  conflict: [
    '本地已有不同记录。请保留原件并重新打开工作台。',
    'Existing evidence differs. Preserve the files and reopen the workbench.',
  ],
  browser: ['浏览器无法启动，请检查 Chromium 安装。', 'Check the Chromium installation.'],
  cleanup: [
    '临时配置清理失败。关闭本次浏览器后请检查临时目录。',
    'Cleanup failed. Close the test browser and check the temporary directory.',
  ],
  crash: ['测试浏览器意外退出，请重新打开。', 'The browser closed unexpectedly. Reopen the test.'],
  closeFirst: [
    '请先关闭全部测试窗口，再确认或切换。',
    'Close all test windows before confirming or switching.',
  ],
  build: ['构建已变化，请重新启动工作台。', 'The build changed. Restart the workbench.'],
  blocked: [
    '仍有发行条件未满足，请刷新查看。',
    'Release requirements remain. Refresh to review them.',
  ],
  network: ['网络连接失败，请重试。', 'Connection failed. Retry.'],
  ci: ['主线检查未完成', 'Main checks incomplete'],
  soak: ['长测数据尚不合格', 'Long-run evidence incomplete'],
  sealed: [
    '已有清单。请先保留原始验收目录。',
    'A manifest already exists. Preserve the original evidence first.',
  ],
  incomplete: ['请先完成所有人工项目。', 'Complete all manual reviews first.'],
  verification: [
    '证据核验未通过。请检查记录、主线状态和 GitHub 连接。',
    'Review the evidence, main branch and GitHub connection.',
  ],
  busy: ['正在执行，请稍候。', 'Working…'],
};
const t = (zh, en) => (lang ? en : zh);
const L = (key) => translations[key]?.[lang] ?? key;
const label = (s) =>
  !lang && names[s]
    ? names[s]
    : s === 'rednote'
      ? 'Rednote'
      : s.charAt(0).toUpperCase() + s.slice(1);
const key = () => site + '/' + mode;
function message(text) {
  $('status').textContent = text;
  $('modalStatus').textContent = text;
}
function item(tag, text) {
  const el = document.createElement(tag);
  el.textContent = text;
  return el;
}
function select(next, kind, focus = true) {
  site = next;
  mode = kind;
  $('authorized').checked = false;
  message('');
  render(false);
  if (focus) $(mode).focus();
}
function buttons() {
  const row = data.rows[key()];
  const signed = mode === 'signed-in',
    done = !!row && row !== 'expired';
  const opened = data.opened === key();
  $('open').disabled = busy || done || data.active || (signed && !$('authorized').checked);
  $('probe').disabled = busy;
  $('retry').hidden = !row;
  $('fail').disabled = $('skip').disabled = $('retry').disabled = busy || data.active;
  $('authorized').disabled = data.active;
  document.querySelectorAll('nav button,.modes button').forEach((el) => {
    el.disabled = data.active || busy;
  });
  $('pass').hidden = $('skip').hidden = $('fail').hidden = done;
  const ready = opened && !data.active && (!signed || $('authorized').checked);
  $('pass').disabled = busy || !ready || !!$('checks').querySelector('input:not(:checked)');
  $('help').textContent = done
    ? t(
        '选择重试可重新核验，先前的判断将失效。',
        'Retry to discard this decision and review again.',
      )
    : data.active
      ? L('closeFirst')
      : opened
        ? t(
            '全部核对后由 styayur 本人确认。',
            'Only styayur may confirm after reviewing each item.',
          )
        : t(
            '打开测试页后才能确认。未观察到的项目请跳过。',
            'Open the test pages before confirming. Skip unobserved steps.',
          );
  $('prepare').disabled = busy || !!data.human.length || !!data.issues.length || !!data.receipt;
  $('checkReceipt').hidden = !data.receipt || data.verified;
  $('update').disabled = busy;
  $('export').disabled = busy;
}
function render(keep = true) {
  const checked = keep
    ? [...$('checks').querySelectorAll('input:checked')].map((el) => el.value)
    : [];
  document.documentElement.lang = lang ? 'en' : 'zh-CN';
  document.title = 'Wumen · ' + L('title');
  for (const id of [
    'title',
    'export',
    'manual',
    'signed-in',
    'gate',
    'detailTitle',
    'issueTitle',
    'close',
    'tech',
    'probe',
    'auto',
    'open',
    'urlTitle',
    'legend',
    'retry',
    'pass',
    'fail',
    'skip',
    'about',
    'update',
    'prepare',
    'checkReceipt',
  ])
    $(id).textContent = L(id);
  $('info').setAttribute('aria-label', L('info'));
  $('locale').textContent = t('EN', '中文');
  $('version').textContent = 'v' + data.id.version;
  $('site').textContent = label(site);
  $('state').textContent = L(data.rows[key()] || 'todo');
  const n = data.id.scope.length * 2;
  $('remaining').textContent = t('已确认 ', 'Confirmed ') + (n - data.human.length) + ' / ' + n;
  $('progress').max = n;
  $('progress').value = n - data.human.length;
  $('progress').setAttribute('aria-label', $('remaining').textContent);
  $('sites').replaceChildren(
    ...data.id.scope.map((s) => {
      const b = item('button', label(s));
      b.setAttribute('aria-current', String(s === site));
      const pending = ['manual', 'signed-in'].filter((m) => data.human.includes(s + '/' + m));
      b.append(item('span', String(2 - pending.length) + '/2'));
      b.onclick = () => select(s, pending[0] || 'manual');
      return b;
    }),
  );
  for (const m of ['manual', 'signed-in']) {
    $(m).setAttribute('aria-pressed', String(m === mode));
    $(m).onclick = () => {
      if (m !== mode) select(site, m);
    };
  }
  const signed = mode === 'signed-in';
  $('observation').hidden = signed;
  $('auth').hidden = !signed;

  $('agree').textContent = L('authorized');
  $('guide').textContent = signed
    ? t(
        '请本人在独立窗口登录，切换页面核实会话后退出账号并关闭窗口。不要在工作台输入任何凭据。',
        'Sign in yourself in the separate window. Navigate, verify your session, sign out and close the window. Never enter credentials here.',
      )
    : t(
        '在临时浏览器中按下列项目操作。核实原生登录入口后请关闭窗口，无需输入账号。',
        'Test the items in the temporary browser. Check the sign-in entry without entering credentials, then close the window.',
      );
  $('urlList').replaceChildren(...data.pages[site].map((url) => item('li', decodeURI(url))));
  $('count').textContent =
    data.pages[site].length + t(' 个页面 · 全新临时环境', ' pages · Fresh profile');
  const r = data.observations[site];
  $('autoResult').textContent = !r
    ? t('只检查公开页面，不计入人工结果。', 'Public pages only. Does not count as human approval.')
    : ['entry', 'scroll', 'detail', 'restore']
        .map(
          (f, i) =>
            [t('入口', 'Entry'), t('滚动', 'Scroll'), t('详情', 'Details'), t('返回', 'Back')][i] +
            ' ' +
            (r[f] === true ? '✓' : r[f] === false ? '×' : '—'),
        )
        .join('   ') +
      (r.stop === 'network'
        ? t(' · 网络错误', ' · Network error')
        : r.stop
          ? t(' · 受限', ' · Guarded')
          : '');
  $('checks').replaceChildren(
    ...data.fields[key()].map((f) => {
      const box = document.createElement('input');
      box.type = 'checkbox';
      box.value = f;
      box.checked = checked.includes(f);
      box.disabled =
        data.opened !== key() || (!!data.rows[key()] && data.rows[key()] !== 'expired');
      box.onchange = buttons;
      const row = document.createElement('label');
      row.append(box, item('span', L(f)));
      return row;
    }),
  );
  const notes = [
    ...data.issues.map((s) => {
      const [k, f] = s.split(' ');
      return L(k) + (f ? ' · ' + f : '');
    }),
    ...data.human.map((k) => {
      const [s, m] = k.split('/');
      return label(s) + ' · ' + L(m) + ' · ' + L(data.rows[k] || 'todo');
    }),
  ];
  if (!data.verified)
    notes.push(t('本人核实并在合并 PR 发布回执', 'Owner acknowledgement on the merged PR'));
  $('issues').replaceChildren(...notes.map((s) => item('li', s)));
  $('issueTitle').textContent = data.verified
    ? t('发行门禁通过', 'Release checks passed')
    : L('issueTitle');
  $('meta').textContent = [
    data.browser,
    data.id.commit,
    'Chromium ' + data.id.buildSha256,
    'Firefox ' + data.id.firefoxSha256,
    data.area,
  ].join('\n');
  $('owner').hidden = !data.receipt;
  if (data.receipt) {
    $('ownerHint').textContent =
      t(
        '请本人核实清单，在此 PR 发表下方原文。请勿编辑。',
        'Verify the manifest and post this exact comment on the PR. Do not edit it.',
      ) +
      ' ' +
      data.receipt.url;
    $('receipt').textContent = data.receipt.text;
  }
  buttons();
}
async function call(action, args = {}) {
  if (busy) return;
  busy = true;
  if (data) buttons();
  const previous = key();
  if (action !== 'status') message(L('busy'));
  let ok = false;
  try {
    const result = await window.wumenReview({ action, site, mode, ...args });
    if (result.error) {
      message(L(['open', 'close'].includes(result.error) ? 'closeFirst' : result.error));
      return;
    }
    data = result;
    if (!site) {
      const [s, m] = (data.human[0] || data.id.scope[0] + '/manual').split('/');
      site = s;
      mode = m;
    }
    render(previous === key() && action !== 'judge');
    if (data.notice) message(L(data.notice));
    else if (action === 'export')
      message(t('报告已导出到 ', 'Report saved to ') + data.area + '/review.zh-CN.md');
    else if (action === 'receipt')
      message(
        data.verified
          ? t('回执已核实，发行门禁通过。', 'Receipt verified. Gate passed.')
          : t('尚未找到有效回执，将自动复核。', 'Waiting for a valid receipt.'),
      );
    else if (action !== 'status' || !previous.startsWith('undefined')) message('');
    if (data.receipt && !data.verified && !receiptTimer)
      receiptTimer = setInterval(() => call('receipt'), 120000);
    if (data.verified) clearInterval(receiptTimer);
    ok = true;
  } catch {
    message(L('verification'));
  } finally {
    busy = false;
    if (data) buttons();
  }
  return ok;
}
function details() {
  lastFocus = document.activeElement;
  $('detail').showModal();
}
$('info').onclick = $('gate').onclick = details;
$('close').onclick = () => $('detail').close();
$('detail').onclose = () => lastFocus?.focus();
$('locale').onclick = () => {
  lang = 1 - lang;
  message('');
  render();
};
$('authorized').onchange = buttons;
$('open').onclick = () => call('open', { authorized: $('authorized').checked });
$('probe').onclick = () => call('probe');
$('update').onclick = () => call('status');
$('export').onclick = () => call('export');
$('prepare').onclick = () => call('prepare');
$('checkReceipt').onclick = () => call('receipt');
async function judge(decision) {
  const keyBefore = key();
  const answers = [...$('checks').querySelectorAll('input:checked')].map((b) => b.value);
  if (
    (await call('judge', { decision, confirm: decision === 'PASS', answers })) &&
    keyBefore === key()
  ) {
    const next = data.human.find((k) => !data.rows[k] || data.rows[k] === 'expired');
    if (decision !== 'RETRY' && next) select(...next.split('/'));
    else if (decision === 'RETRY') select(site, mode);
    else $('gate').focus();
  }
}
$('choices').onsubmit = (event) => {
  event.preventDefault();
  if (!$('pass').disabled) void judge('PASS');
};
for (const [id, decision] of [
  ['fail', 'FAIL'],
  ['skip', 'SKIP'],
  ['retry', 'RETRY'],
])
  $(id).onclick = () => judge(decision);
void call('status');
setInterval(async () => {
  if (data?.active && !busy && !(await window.wumenReview({ action: 'active' })))
    void call('status');
}, 1500);
