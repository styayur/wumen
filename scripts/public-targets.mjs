export const publicLinks = {
  zhihu: ['a[href*="/answer/"]', /^\/question\/\d+\/answer\/\d+/],
  xiaohongshu: ['a[href*="/explore/"]', /^\/explore\/[\da-f]+/],
  rednote: ['a[href*="/explore/"]', /^\/explore\/[\da-f]+/],
  weibo: ['article a[href*="weibo.com/"]', /^\/\d+\/[\w]+/],
  douyin: ['a[href*="/video/"]', /^\/video\/\d+/],
  bilibili: ['a[href*="/video/BV"]', /^\/video\/BV[\w]+/],
  x: ['article a[href*="/status/"]', /^\/\w+\/status\/\d+/],
  facebook: ['[role="article"] a[href*="/posts/"]', /^\/[\w.]+\/posts\/[\w]+/],
  pinterest: ['a[href*="/pin/"]', /^\/pin\/\d+/],
  quora: ['article a[href*="/answer/"]', /^\/[\w-]+\/answer\/[\w-]+/],
  tiktok: ['a[href*="/video/"]', /^\/@[\w.]+\/video\/\d+/],
  linkedin: ['main a[href*="/posts/"]', /^\/posts\/[\w-]+/],
  youtube: ['ytd-rich-item-renderer a[href*="/watch?v="]', /^\/watch$/],
  medium: ['article a[href*="/@"]', /^\/@[\w.]+\/[\w-]+-[a-f0-9]{10,}$/],
};
export const targets = {
  threads: ['www.threads.com/', 'a[href*="/post/"]', 'a[href*="/post/"]'],
  instagram: [
    'www.instagram.com/instagram/',
    'main a[href*="/p/"],main a[href*="/reel/"],article img',
    ':is(main a[href*="/p/"],main a[href*="/reel/"])',
  ],
  reddit: ['www.reddit.com/r/space/', 'shreddit-post', 'a[href*="/comments/"]'],
  zhihu: ['www.zhihu.com/question/19550225', '.RichText,.AnswerItem'],
  xiaohongshu: ['www.xiaohongshu.com/explore', '.note-item'],
  weibo: ['weibo.com/', 'article,.WB_text'],
  douyin: ['www.douyin.com/', '[data-e2e="feed-active-video"] video'],
  bilibili: ['www.bilibili.com/', '.bili-video-card'],
  rednote: ['www.rednote.com/', '.note-item'],
  x: ['x.com/NASA', 'article[data-testid="tweet"]'],
  facebook: ['www.facebook.com/NASA/', '[role=article]'],
  pinterest: ['www.pinterest.com/', 'a[href*="/pin/"] img'],
  quora: ['www.quora.com/', '[itemtype$="/Answer"],article [itemprop="text"]'],
  tiktok: ['www.tiktok.com/', 'main video,a[href*="/video/"] img'],
  linkedin: [
    'www.linkedin.com/company/nasa/',
    'main article,main .description__text,main [data-test-id="about-us"]',
  ],
  youtube: ['www.youtube.com/', 'ytd-rich-item-renderer a[href*="/watch"]'],
  medium: ['medium.com/', 'article p'],
};

// Do not interact with sign-in routes, even when they contain a preview feed.
export function protectedRoute(pathname) {
  return /\/(?:captcha|login|newlogin|signup|signin|website-login|challenge|checkpoint)(?:\/|$)/i.test(
    pathname,
  );
}
