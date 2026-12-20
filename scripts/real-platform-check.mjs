import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const EXTENSION_PATH = path.resolve('.output/chrome-mv3');
const SCREENSHOTS = path.resolve('docs/testing/screenshots');
const RESULT_FILE = path.resolve('docs/testing/real-platform-results.json');

const ACCEPTANCE_MODEL = {
  implementation: '代码与规则已实现，不代表平台有效',
  automated: 'fixture / jsdom 自动化通过，不代表真实平台通过',
  live: '全新未登录配置自然访问真实公网：observed / blocked / unreachable / failed',
  manual: '人工在真实平台验收；本轮未执行',
};

const TARGETS = [
  {
    id: 'zhihu-question',
    site: 'zhihu',
    surface: '公开问题页',
    url: 'https://www.zhihu.com/question/19550225',
    waitMs: 6000,
    loginSelectors: ['.signFlowModal', '.Modal-backdrop', '.LoginGuide'],
    contentSelectors: {
      question: ['.QuestionHeader-title', 'h1'],
      answer: ['.RichText', '.AnswerItem'],
    },
  },
  {
    id: 'xiaohongshu-explore',
    site: 'xiaohongshu',
    surface: '公开笔记流（匿名无法取得可打开的笔记 URL）',
    url: 'https://www.xiaohongshu.com/explore',
    waitMs: 6000,
    loginSelectors: ['.login-container', '.login-modal', '.reds-mask', '.login-mask'],
    contentSelectors: {
      note: ['section.note-item', '.note-item', '.note-content'],
    },
  },
  {
    id: 'douyin-home',
    site: 'douyin',
    surface: '首页',
    url: 'https://www.douyin.com/',
    waitMs: 6000,
    loginSelectors: ['.login-mask', '.login-panel', '[class*="login-container"]', '[id*="login"]'],
    contentSelectors: {
      feed: ['[data-e2e="feed-active-video"]', '.video-card', '#sliderVideo'],
    },
  },
  {
    id: 'bilibili-video',
    site: 'bilibili',
    surface: '视频详情页',
    url: 'https://www.bilibili.com/video/BV1GJ411x7h7',
    waitMs: 10000,
    loginSelectors: ['.bili-mini-mask', '.bili-mini-login', '.login-panel', '.login-panel-popover'],
    contentSelectors: {
      player: ['#bilibili-player', '.bpx-player-container', 'video'],
      title: ['h1.video-title', '.video-title', 'h1'],
    },
  },
  {
    id: 'bilibili-search',
    site: 'bilibili',
    surface: '搜索页',
    url: 'https://search.bilibili.com/all?keyword=%E7%BA%AA%E5%BD%95%E7%89%87',
    waitMs: 10000,
    loginSelectors: ['.bili-mini-mask', '.bili-mini-login', '.login-panel'],
    contentSelectors: {
      results: ['.b-video-card', '.video-item', '.bili-video-card', '.search-page-video'],
    },
  },
  {
    id: 'bilibili-comments',
    site: 'bilibili',
    surface: '视频评论区',
    url: 'https://www.bilibili.com/video/BV1GJ411x7h7#comment',
    waitMs: 10000,
    scroll: true,
    loginSelectors: ['.bili-mini-mask', '.bili-mini-login', '.login-panel', '.login-panel-popover'],
    contentSelectors: {
      comments: ['bili-comment-thread-renderer', 'bili-comments', '.reply-item', '.comment-list'],
    },
  },
  {
    id: 'weibo-home',
    site: 'weibo',
    surface: '首页',
    url: 'https://weibo.com/',
    waitMs: 6000,
    loginSelectors: ['.woo-modal', '.login-popup', '[class*="login"]'],
    contentSelectors: {
      feed: ['.Feed', '[class*="Feed"]'],
    },
  },
];

const BLOCKED_PATTERNS =
  /验证码|安全验证|安全限制|访问异常|异常访问|请完成验证|当前笔记暂时无法浏览|captcha|Access Denied|403 Forbidden/i;
const LOGIN_REDIRECT = /\/signin|\/login|website-login|newlogin|verify|captcha|\/404/i;

mkdirSync(SCREENSHOTS, { recursive: true });

const context = await chromium.launchPersistentContext('', {
  channel: 'chromium',
  headless: true,
  locale: 'zh-CN',
  viewport: { width: 1280, height: 800 },
  args: [`--disable-extensions-except=${EXTENSION_PATH}`, `--load-extension=${EXTENSION_PATH}`],
});

const targets = [];

for (const target of TARGETS) {
  const page = await context.newPage();
  const result = {
    id: target.id,
    site: target.site,
    surface: target.surface,
    url: target.url,
    live: 'not_executed',
    httpStatus: null,
    finalUrl: '',
    title: '',
    wumen: {
      style: false,
      hiddenCount: 0,
      copyCount: 0,
      visibleLoginOverlays: 0,
    },
    content: {
      detected: false,
      selectorCounts: {},
    },
    note: '',
  };

  try {
    const response = await page.goto(target.url, {
      waitUntil: 'domcontentloaded',
      timeout: 45_000,
    });
    result.httpStatus = response?.status() ?? null;
    await page.waitForTimeout(target.waitMs);
    if (target.scroll) {
      await page.evaluate(() => {
        window.scrollTo(0, document.body.scrollHeight);
        window.scrollBy(0, -400);
      });
      await page.waitForTimeout(3000);
    }

    const signals = await page.evaluate(
      ({ loginSelectors, contentSelectors }) => {
        const isVisible = (element) => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return (
            style.display !== 'none' &&
            style.visibility !== 'hidden' &&
            Number(style.opacity) > 0 &&
            rect.width > 0 &&
            rect.height > 0
          );
        };
        const counts = {};
        for (const [key, selectors] of Object.entries(contentSelectors)) {
          counts[key] = selectors.reduce(
            (total, selector) => total + document.querySelectorAll(selector).length,
            0,
          );
        }
        return {
          url: `${location.origin}${location.pathname}`,
          title: document.title,
          style: Boolean(document.getElementById('wumen-style')),
          hiddenCount: document.querySelectorAll('[data-wumen-hidden]').length,
          copyCount: document.querySelectorAll('[data-wumen-copy]').length,
          visibleLoginOverlays: loginSelectors.reduce(
            (total, selector) =>
              total + Array.from(document.querySelectorAll(selector)).filter(isVisible).length,
            0,
          ),
          text: (document.body?.innerText ?? '').slice(0, 4000),
          selectorCounts: counts,
        };
      },
      {
        loginSelectors: target.loginSelectors,
        contentSelectors: target.contentSelectors,
      },
    );

    result.finalUrl = signals.url;
    result.title = signals.title;
    result.wumen = {
      style: signals.style,
      hiddenCount: signals.hiddenCount,
      copyCount: signals.copyCount,
      visibleLoginOverlays: signals.visibleLoginOverlays,
    };
    result.content = {
      detected: Object.values(signals.selectorCounts).some((count) => count > 0),
      selectorCounts: signals.selectorCounts,
    };

    const status = result.httpStatus ?? 0;
    if (
      BLOCKED_PATTERNS.test(`${signals.title} ${signals.text}`) ||
      LOGIN_REDIRECT.test(signals.url) ||
      status === 403
    ) {
      result.live = 'blocked';
      result.note = '平台返回登录、验证码、安全限制或访问拒绝，无法进行免登录验收';
    } else if (status >= 400) {
      result.live = 'unreachable';
      result.note = `页面返回 HTTP ${status}，未进入验收`;
    } else if (!signals.style) {
      result.live = 'failed';
      result.note = '页面自然加载，但未检测到 Wumen 注入，内容脚本可能未运行';
    } else {
      result.live = 'observed';
      result.note = result.content.detected
        ? '页面自然加载，Wumen 已注入且目标内容存在；仅自动观测，不是人工验收'
        : '页面自然加载且 Wumen 已注入，但采集窗口内未检测到目标内容；仅自动观测';
    }
  } catch (error) {
    result.live = 'unreachable';
    result.note = `访问失败：${error instanceof Error ? error.message : String(error)}`;
  }

  try {
    await page.screenshot({
      path: path.join(SCREENSHOTS, `real-${target.id}.png`),
      fullPage: false,
    });
  } catch {
    // Screenshot failures do not change the result.
  }

  await page.close();
  targets.push(result);
  console.info(
    `${target.id}: ${result.live} | ${result.finalUrl} | hidden=${result.wumen.hiddenCount} | content=${result.content.detected}`,
  );
}

await context.close();

const sites = {};
for (const target of targets) {
  const entry = (sites[target.site] ??= {
    site: target.site,
    implementation: 'implemented',
    automated: 'see tests',
    live: 'not_executed',
    manual: 'not_executed',
    targets: [],
  });
  entry.targets.push(target.id);
  if (entry.live === 'not_executed' || target.live === 'observed') {
    entry.live = target.live;
  }
}

const payload = {
  executedAt: new Date().toISOString(),
  build: 'WUMEN_E2E=1 (pre-granted host permissions; test build)',
  browser: 'Playwright Chromium, fresh persistent profile, not signed in',
  model: ACCEPTANCE_MODEL,
  sites,
  targets,
};
writeFileSync(RESULT_FILE, `${JSON.stringify(payload, null, 2)}\n`);
console.info(`results written to ${RESULT_FILE}`);
