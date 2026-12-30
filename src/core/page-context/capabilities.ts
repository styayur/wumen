import type { FeatureId, SiteDefinition } from '@/shared/types';
import type { PageType } from './index';

export type Region = 'body' | 'player' | 'author' | 'works' | 'comments' | 'feed' | 'pagination';

const reading = ['body', 'author', 'comments', 'pagination'] as const;
const media = ['player', 'body', 'author', 'comments', 'feed', 'pagination'] as const;
const lists = ['feed', 'pagination'] as const;

/** A route plan is static. Actual media readiness, intent and access are checked at use time. */
export function planFor(site: SiteDefinition, page: PageType) {
  const id = site.id;
  const short = id === 'douyin' || id === 'tiktok';
  const playback =
    page === 'player' ||
    (page === 'detail' && (id === 'youtube' || id === 'tiktok')) ||
    (short && (page === 'home' || page === 'feed'));
  const kind =
    page === 'live'
      ? 'live'
      : playback
        ? short
          ? 'short-video'
          : 'video'
        : page === 'profile'
          ? 'profile'
          : page === 'detail'
            ? id === 'zhihu' || id === 'quora'
              ? 'qa'
              : id === 'medium' || id === 'bilibili'
                ? 'article'
                : 'post'
            : page === 'home' || page === 'feed' || page === 'search'
              ? 'feed'
              : 'unavailable';
  const regions: readonly Region[] =
    kind === 'unavailable'
      ? []
      : kind === 'profile'
        ? ['author', 'works', 'pagination']
        : kind === 'live'
          ? ['player', 'author', 'comments']
          : playback
            ? media
            : kind === 'feed'
              ? lists
              : reading;
  const features = site.capabilities.filter((feature) => {
    if (kind === 'unavailable') return false;
    switch (feature) {
      case 'player':
      case 'video':
        return playback;
      case 'continuity':
        return (
          playback ||
          (page === 'detail' && (id === 'zhihu' || id === 'bilibili' || id === 'douyin'))
        );
      case 'live':
        return kind === 'feed' || page === 'profile' || page === 'player';
      default:
        return true;
    }
  });
  return { kind, regions, features, maturity: site.status };
}

export function activeFeatures(
  site: SiteDefinition,
  page: PageType,
  hasVideo: boolean,
): readonly FeatureId[] {
  return planFor(site, page).features.filter((f) => hasVideo || (f !== 'video' && f !== 'player'));
}
