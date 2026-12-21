import { afterEach, expect, it } from 'vitest';
import { getRulesForSite } from '@/adapters';
import { RuleEngine } from '@/core/rule-engine';
import { requireSiteById } from '@/shared/sites';
import { allFeatures } from '../helpers';

const surfaces = {
  zhihu: 'signFlowModal',
  xiaohongshu: 'login-container',
  douyin: 'login-panel',
  bilibili: 'bili-mini-login',
  weibo: 'login-popup',
  rednote: 'xhs-login-modal',
} as const;
let engine: RuleEngine;
afterEach(() => {
  engine?.restore();
  document.body.replaceChildren();
});

it.each(Object.entries(surfaces))('keeps native actions during %s layout reuse', (id, name) => {
  const site = requireSiteById(id as keyof typeof surfaces);
  document.body.innerHTML =
    '<header><button class="' +
    name +
    '">登录</button></header><div class="' +
    name +
    '"><input type="password"></div><div class="' +
    name +
    '">登录提示</div>';
  const [entry, field, reused] = [...document.querySelectorAll<HTMLElement>('.' + name)] as [
    HTMLElement,
    HTMLElement,
    HTMLElement,
  ];
  engine = new RuleEngine({
    document,
    site,
    rules: getRulesForSite(site.id),
    features: allFeatures(),
  });
  engine.apply();
  const visible = (el: HTMLElement) => expect.soft(getComputedStyle(el).display).not.toBe('none');
  visible(entry);
  visible(field);
  const input = document.createElement('input');
  input.type = 'search';
  reused.append(input);
  engine.apply({ added: [input], removed: [], parents: [reused], text: [], attributes: new Map() });
  visible(reused);
  expect.soft(document.querySelector('[data-wumen-scroll]')).toBeNull();
  input.focus();
  expect(document.activeElement).toBe(input);
  reused.innerHTML = '<a href="/login">登录</a>';
  engine.apply();
  visible(reused);
  reused.innerHTML = '<span>验证码</span>';
  engine.apply();
  visible(reused);
  expect.soft(document.querySelector('[data-wumen-scroll]')).toBeNull();
});
