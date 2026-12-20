// Closed vocabulary for locally packaged invitations. No arbitrary selectors,
// action scripts, regular expressions, network reads or persistent exceptions.
export const invitationRules = [
  {
    id: 'linkedin-company-invitation',
    version: 1,
    origin: 'https://www.linkedin.com',
    page: 'company',
    feature: 'login-wall',
    surface: 'contextual-sign-in',
    heading: 'Sign in to see who you already know at ',
    actions: ['Dismiss', 'Sign in with Email', 'Join now'],
    guard: 'public-company-with-separate-login',
    operation: 'hide-portal',
    verify: 'public-content-and-login',
    budgetMs: 16,
    onFailure: 'restore-and-pause',
    fixture: 'linkedin-company.html',
  },
  {
    id: 'linkedin-company-app',
    version: 1,
    origin: 'https://www.linkedin.com',
    page: 'company',
    feature: 'app-prompt',
    surface: 'app-upsell',
    heading: 'LinkedIn is better on the app',
    actions: ['Open the app', 'Dismiss'],
    guard: 'public-company-with-separate-login',
    operation: 'hide-card',
    verify: 'public-content-and-login',
    budgetMs: 12,
    onFailure: 'restore-and-pause',
    fixture: 'linkedin-company.html',
  },
  {
    id: 'linkedin-post-invitation',
    version: 1,
    origin: 'https://www.linkedin.com',
    page: 'posts',
    feature: 'login-wall',
    surface: 'contextual-sign-in',
    heading: 'Sign in to view more content',
    actions: ['Dismiss', 'Sign in with Email', 'Join now'],
    guard: 'public-post-with-separate-login',
    operation: 'hide-portal',
    verify: 'public-content-and-login',
    budgetMs: 16,
    onFailure: 'restore-and-pause',
    fixture: 'linkedin-company.html',
  },
  {
    id: 'linkedin-post-app',
    version: 1,
    origin: 'https://www.linkedin.com',
    page: 'posts',
    feature: 'app-prompt',
    surface: 'app-upsell',
    heading: 'Never miss a beat on the app',
    actions: ['Open the app', 'Dismiss'],
    guard: 'public-post-with-separate-login',
    operation: 'hide-card',
    verify: 'public-content-and-login',
    budgetMs: 12,
    onFailure: 'restore-and-pause',
    fixture: 'linkedin-company.html',
  },
] as const;

export const localizedInvitations = [
  {
    company: ['登录看看您认识', '的哪些人'],
    posts: '登录查看更多内容',
    login: '登录',
    actions: ['关闭', '使用邮箱登录', '立即加入'],
  },
  {
    company: ['登入', '後尋找相識的會員'],
    posts: '登入以瀏覽較多內容',
    login: '登入',
    actions: ['關閉', '用 Email 登入', '立即加入'],
  },
  {
    company: ['サインインして', 'の知り合いを見つけましょう'],
    posts: 'サインインしてコンテンツをさらに表示',
    login: 'サインイン',
    actions: ['閉じる', 'メールでサインイン', '今すぐ登録'],
  },
] as const;

export type InvitationRule = (typeof invitationRules)[number];

// Reject sparse arrays and accessors before iterating declarative JSON.
function plainList(value: unknown, max: number): value is unknown[] {
  if (
    !Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Array.prototype ||
    !value.length ||
    value.length > max ||
    Reflect.ownKeys(value).length !== value.length + 1
  )
    return false;
  for (let i = 0; i < value.length; i++) {
    const field = Object.getOwnPropertyDescriptor(value, i);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) return false;
  }
  return true;
}

// Validate JSON at the build/test boundary. The runtime consumes only this
// local typed registry. Capability pairs cannot be recombined by a rule.
export function validateInvitations(data: unknown): void {
  if (!plainList(data, 4)) throw new TypeError('Invalid invitation registry');
  const ids = new Set<string>();
  const fields = [
    'id',
    'version',
    'origin',
    'page',
    'feature',
    'surface',
    'heading',
    'actions',
    'guard',
    'operation',
    'verify',
    'budgetMs',
    'onFailure',
    'fixture',
  ];
  for (const record of data) {
    if (
      !record ||
      typeof record !== 'object' ||
      Object.getPrototypeOf(record) !== Object.prototype ||
      Reflect.ownKeys(record).length !== fields.length ||
      !fields.every(
        (key) =>
          Object.getOwnPropertyDescriptor(record, key)?.enumerable &&
          Object.hasOwn(Object.getOwnPropertyDescriptor(record, key)!, 'value'),
      )
    )
      throw new TypeError('Invalid invitation fields');
    const {
      id,
      version,
      origin,
      page,
      feature,
      surface,
      heading,
      actions,
      guard,
      operation,
      verify,
      budgetMs,
      onFailure,
      fixture,
    } = record as Record<string, unknown>;
    const required =
      surface === 'app-upsell'
        ? ['Open the app', 'Dismiss']
        : ['Dismiss', 'Sign in with Email', 'Join now'];
    if (
      typeof id !== 'string' ||
      id !==
        'linkedin-' +
          (page === 'company' ? 'company' : 'post') +
          (surface === 'app-upsell' ? '-app' : '-invitation') ||
      ids.has(id) ||
      typeof version !== 'number' ||
      !Number.isSafeInteger(version) ||
      version < 1 ||
      origin !== 'https://www.linkedin.com' ||
      (page !== 'company' && page !== 'posts') ||
      !(
        (surface === 'app-upsell' && feature === 'app-prompt' && operation === 'hide-card') ||
        (surface === 'contextual-sign-in' &&
          feature === 'login-wall' &&
          operation === 'hide-portal')
      ) ||
      typeof heading !== 'string' ||
      heading.trim().length < 15 ||
      heading.length > 120 ||
      !plainList(actions, required.length) ||
      !required.every((action) => actions.includes(action)) ||
      guard !==
        (page === 'posts'
          ? 'public-post-with-separate-login'
          : 'public-company-with-separate-login') ||
      verify !== 'public-content-and-login' ||
      typeof budgetMs !== 'number' ||
      !Number.isSafeInteger(budgetMs) ||
      budgetMs < 1 ||
      budgetMs > 20 ||
      onFailure !== 'restore-and-pause' ||
      fixture !== 'linkedin-company.html'
    )
      throw new TypeError('Unsupported invitation capability');
    ids.add(id);
  }
}
