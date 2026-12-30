import { FEATURE_ORDER } from '@/shared/constants';
import { getSiteById } from '@/shared/sites';
import type { Confidence, FeatureId, Rule, RuleAction, SiteId } from '@/shared/types';
import type { PageType } from '../page-context';

interface BaseRuleSpec {
  readonly id: string;
  readonly siteId: SiteId;
  readonly featureId: FeatureId;
  readonly pageTypes: readonly PageType[];
  readonly priority: number;
  readonly confidence: Confidence;
  readonly source: { readonly name: string; readonly version: string };
  readonly lifecycle: 'page';
  readonly reversible: true;
}

export interface LegacyDomRuleSpec extends BaseRuleSpec {
  readonly description: string;
  readonly enabledByDefault: boolean;
  readonly match: {
    readonly selector: string;
    readonly exceptions?: readonly string[];
    readonly textPatterns?: readonly string[];
  };
  readonly action: {
    readonly kind: 'legacy-dom';
    readonly action: RuleAction;
    readonly unlockScroll?: boolean;
  };
  readonly guard?: {
    readonly requireAny?: readonly string[];
    readonly requireLoginSignal?: boolean;
    readonly destination?: 'bilibili-commercial' | 'ad-tracker';
    readonly maxMatches?: number;
    readonly protect?: readonly string[];
  };
  readonly sideEffects?: string;
}

export interface BilibiliProceduralHideRuleSpec extends BaseRuleSpec {
  readonly siteId: 'bilibili';
  readonly featureId: 'live';
  readonly match: { readonly selector: string; readonly predicate: 'bilibili-live-card' };
  readonly protect: { readonly selectors: readonly string[] };
  readonly action: { readonly kind: 'procedural-hide' };
}

export type RuleSpec = LegacyDomRuleSpec | BilibiliProceduralHideRuleSpec;

export function isBilibiliProceduralHideRule(
  spec: RuleSpec,
): spec is BilibiliProceduralHideRuleSpec {
  return spec.action.kind === 'procedural-hide';
}

const PAGE_TYPE_NAMES = {
  unknown: true,
  home: true,
  search: true,
  detail: true,
  player: true,
  live: true,
  login: true,
  feed: true,
  profile: true,
} satisfies Record<PageType, true>;
const PAGE_TYPES = Object.freeze(Object.keys(PAGE_TYPE_NAMES) as PageType[]);
const CONFIDENCES: readonly Confidence[] = ['high', 'medium', 'low'];
const LEGACY_ACTIONS = {
  hide: true,
  removeOverlay: true,
  restoreScroll: true,
  restoreSelection: true,
  restoreCopy: true,
  hideBanner: true,
  filterSponsoredContent: true,
} satisfies Record<RuleAction, true>;
const COMMON_FIELDS = [
  'id',
  'siteId',
  'featureId',
  'pageTypes',
  'match',
  'action',
  'priority',
  'confidence',
  'source',
  'lifecycle',
  'reversible',
];
const GUARD_FIELDS = ['requireAny', 'requireLoginSignal', 'maxMatches', 'protect', 'destination'];

export interface RuleSpecValidationOptions {
  /** Use this document's selector parser (defaults to the current document). */
  readonly document?: Pick<Document, 'createDocumentFragment'>;
}

function invalid(field: string, reason: string): never {
  throw new TypeError(`Invalid RuleSpec ${field}: ${reason}`);
}

function record(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null) invalid(path, 'expected a plain data object');
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) {
    invalid(path, 'expected a plain data object');
  }
  for (const key of Reflect.ownKeys(value)) {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (typeof key !== 'string' || !descriptor?.enumerable || !('value' in descriptor)) {
      invalid(path, 'expected enumerable string keys with data values');
    }
  }
  return value as Record<string, unknown>;
}

function onlyFields(value: Record<string, unknown>, path: string, fields: readonly string[]): void {
  for (const key of Object.keys(value)) {
    if (!fields.includes(key)) invalid(`${path}.${key}`, 'unsupported field');
  }
}

function objectFields(
  value: unknown,
  path: string,
  fields: readonly string[],
): Record<string, unknown> {
  const object = record(value, path);
  onlyFields(object, path, fields);
  return object;
}

function nonblank(value: unknown, path: string): asserts value is string {
  if (typeof value !== 'string' || value.trim() === '') invalid(path, 'expected a nonblank string');
}

function boolean(value: unknown, path: string): void {
  if (typeof value !== 'boolean') invalid(path, 'expected a boolean');
}

function list(
  value: unknown,
  path: string,
  check: (entry: unknown, path: string) => void,
  nonempty = false,
): void {
  if (!Array.isArray(value) || (nonempty && value.length === 0)) {
    invalid(path, nonempty ? 'expected a nonempty array' : 'expected an array');
  }
  // JSON arrays cannot carry extra fields, sparse entries or accessors.
  if (
    Object.getPrototypeOf(value) !== Array.prototype ||
    Reflect.ownKeys(value).length !== value.length + 1
  ) {
    invalid(path, 'expected a dense data array');
  }
  for (let index = 0; index < value.length; index++) {
    const descriptor = Object.getOwnPropertyDescriptor(value, index);
    if (!descriptor?.enumerable || !('value' in descriptor))
      invalid(path, 'expected a dense data array');
    check(descriptor.value, `${path}[${index}]`);
  }
}

function optional(
  object: Record<string, unknown>,
  key: string,
  path: string,
  check: (value: unknown, path: string) => void,
): void {
  if (Object.hasOwn(object, key)) check(object[key], `${path}.${key}`);
}

/** Validate untrusted data before using it as a rule. Throws with the offending field. */
export function validateRuleSpec(
  value: unknown,
  options: RuleSpecValidationOptions = {},
): asserts value is RuleSpec {
  const spec = record(value, 'rule');
  const action = record(spec.action, 'action');
  if (action.kind !== 'legacy-dom' && action.kind !== 'procedural-hide') {
    invalid('action.kind', 'expected legacy-dom or procedural-hide');
  }
  const native = action.kind === 'procedural-hide';
  onlyFields(spec, 'rule', [
    ...COMMON_FIELDS,
    ...(native ? ['protect'] : ['description', 'enabledByDefault', 'guard', 'sideEffects']),
  ]);

  nonblank(spec.id, 'id');
  nonblank(spec.siteId, 'siteId');
  const site = getSiteById(spec.siteId);
  if (!site) invalid('siteId', 'unknown site');
  const feature = FEATURE_ORDER.find((id) => id === spec.featureId);
  if (!feature) invalid('featureId', 'unknown feature');
  // Shipped legacy rules include opt-in recommendation filters, even where the
  // site does not advertise that capability. The adapter must not drop them.
  if (!site.capabilities.includes(feature) && (native || feature !== 'recommend')) {
    invalid('featureId', `feature is not supported by ${site.id}`);
  }
  if (native && (site.id !== 'bilibili' || feature !== 'live')) {
    invalid('featureId', 'procedural-hide requires the Bilibili live feature');
  }

  const pageTypes = new Set<string>();
  list(
    spec.pageTypes,
    'pageTypes',
    (entry, path) => {
      if (typeof entry !== 'string' || !Object.hasOwn(PAGE_TYPE_NAMES, entry)) {
        invalid(path, 'unknown page type');
      }
      if (pageTypes.has(entry)) invalid(path, 'duplicate page type');
      pageTypes.add(entry);
    },
    true,
  );
  if (!Number.isSafeInteger(spec.priority)) invalid('priority', 'expected a safe integer');
  if (!CONFIDENCES.some((confidence) => spec.confidence === confidence)) {
    invalid('confidence', 'expected high, medium, or low');
  }
  const source = objectFields(spec.source, 'source', ['name', 'version']);
  nonblank(source.name, 'source.name');
  nonblank(source.version, 'source.version');
  if (spec.lifecycle !== 'page') invalid('lifecycle', 'expected page');
  if (spec.reversible !== true) invalid('reversible', 'rules must be reversible');

  let parser: DocumentFragment | undefined;
  const selector = (entry: unknown, path: string): void => {
    nonblank(entry, path);
    const doc = options.document ?? globalThis.document;
    if (!doc) invalid(path, 'a document is required to validate CSS selectors');
    parser ??= doc.createDocumentFragment();
    try {
      parser.querySelector(entry);
    } catch {
      invalid(path, 'invalid CSS selector');
    }
  };
  const selectors = (entry: unknown, path: string): void => list(entry, path, selector);
  const match = objectFields(
    spec.match,
    'match',
    native ? ['selector', 'predicate'] : ['selector', 'exceptions', 'textPatterns'],
  );
  selector(match.selector, 'match.selector');
  if (native) {
    onlyFields(action, 'action', ['kind']);
    if (match.predicate !== 'bilibili-live-card') {
      invalid('match.predicate', 'expected bilibili-live-card');
    }
    const protect = objectFields(spec.protect, 'protect', ['selectors']);
    list(protect.selectors, 'protect.selectors', selector, true);
  } else {
    onlyFields(action, 'action', ['kind', 'action', 'unlockScroll']);
    if (typeof action.action !== 'string' || !Object.hasOwn(LEGACY_ACTIONS, action.action)) {
      invalid('action.action', 'unknown legacy DOM action');
    }
    optional(action, 'unlockScroll', 'action', boolean);
    nonblank(spec.description, 'description');
    boolean(spec.enabledByDefault, 'enabledByDefault');
    optional(spec, 'sideEffects', 'rule', (entry, path) => {
      if (typeof entry !== 'string') invalid(path, 'expected a string');
    });
    optional(match, 'exceptions', 'match', selectors);
    optional(match, 'textPatterns', 'match', (entry, path) => list(entry, path, nonblank));
    optional(spec, 'guard', 'rule', (entry, path) => {
      const guard = objectFields(entry, path, GUARD_FIELDS);
      optional(guard, 'requireAny', path, selectors);
      optional(guard, 'protect', path, selectors);
      optional(guard, 'requireLoginSignal', path, boolean);
      optional(guard, 'destination', path, (value, field) => {
        if (
          site.id !== 'bilibili' ||
          feature !== 'ads' ||
          (value !== 'bilibili-commercial' && value !== 'ad-tracker')
        ) {
          invalid(field, 'expected a supported Bilibili ad destination');
        }
      });
      optional(guard, 'maxMatches', path, (count, field) => {
        if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 1) {
          invalid(field, 'expected a positive safe integer');
        }
      });
    });
  }
}

function freezeTree<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const entry of Object.values(value)) freezeTree(entry);
    Object.freeze(value);
  }
  return value;
}

// A new field added to Rule or RuleGuard must be handled explicitly, and an
// unexpected own field from a JS caller must not be silently discarded.
function rejectUnmapped(extra: Record<PropertyKey, never>, path: string): void {
  if (Reflect.ownKeys(extra).length > 0) invalid(path, 'contains unmapped fields');
}

/** Adapt a legacy DOM rule without adding page restrictions or losing its options. */
export function adaptLegacyRule(
  rule: Rule,
  options: RuleSpecValidationOptions = {},
): LegacyDomRuleSpec {
  record(rule, 'legacy rule');
  const {
    id,
    platform,
    feature,
    description,
    selector,
    action,
    priority,
    confidence,
    enabledByDefault,
    exceptions,
    source,
    version,
    textPatterns,
    unlockScroll,
    guard,
    sideEffects,
    ...unmapped
  } = rule;
  rejectUnmapped(unmapped, 'legacy rule');

  let adaptedGuard: LegacyDomRuleSpec['guard'];
  if (guard !== undefined) {
    // Check the shape even for untyped callers; do not turn a bad guard into an empty one.
    record(guard, 'legacy guard');
    const { requireAny, requireLoginSignal, maxMatches, protect, destination, ...extraGuard } =
      guard;
    rejectUnmapped(extraGuard, 'legacy guard');
    adaptedGuard = {
      ...(requireAny !== undefined && { requireAny }),
      ...(requireLoginSignal !== undefined && { requireLoginSignal }),
      ...(maxMatches !== undefined && { maxMatches }),
      ...(protect !== undefined && { protect }),
      ...(destination !== undefined && { destination }),
    };
  }
  const spec: LegacyDomRuleSpec = {
    id,
    siteId: platform,
    featureId: feature,
    pageTypes: PAGE_TYPES,
    description,
    enabledByDefault,
    match: {
      selector,
      ...(exceptions !== undefined && { exceptions }),
      ...(textPatterns !== undefined && { textPatterns }),
    },
    action: { kind: 'legacy-dom', action, ...(unlockScroll !== undefined && { unlockScroll }) },
    priority,
    confidence,
    source: { name: source, version },
    lifecycle: 'page',
    reversible: true,
    ...(adaptedGuard !== undefined && { guard: adaptedGuard }),
    ...(sideEffects !== undefined && { sideEffects }),
  };
  validateRuleSpec(spec, options);
  return freezeTree(structuredClone(spec));
}

export function toLegacyRule(spec: LegacyDomRuleSpec): Rule {
  const { match, action, source, guard } = spec;
  return {
    id: spec.id,
    platform: spec.siteId,
    feature: spec.featureId,
    description: spec.description,
    selector: match.selector,
    action: action.action,
    confidence: spec.confidence,
    priority: spec.priority,
    enabledByDefault: spec.enabledByDefault,
    source: source.name,
    version: source.version,
    ...(match.exceptions && { exceptions: [...match.exceptions] }),
    ...(match.textPatterns && { textPatterns: [...match.textPatterns] }),
    ...(action.unlockScroll !== undefined && { unlockScroll: action.unlockScroll }),
    ...(spec.sideEffects !== undefined && { sideEffects: spec.sideEffects }),
    ...(guard && {
      guard: {
        ...(guard.requireAny && { requireAny: [...guard.requireAny] }),
        ...(guard.requireLoginSignal !== undefined && {
          requireLoginSignal: guard.requireLoginSignal,
        }),
        ...(guard.maxMatches !== undefined && { maxMatches: guard.maxMatches }),
        ...(guard.protect && { protect: [...guard.protect] }),
        ...(guard.destination && { destination: guard.destination }),
      },
    }),
  };
}

export interface RuleSpecFilter {
  readonly siteId?: SiteId;
  readonly featureId?: FeatureId;
  readonly pageType?: PageType;
}

/** Validated immutable snapshots. IDs are unique across all sites and rule kinds. */
export class RuleRegistry {
  private readonly byId = new Map<string, RuleSpec>();

  constructor(
    specs: Iterable<RuleSpec> = [],
    private readonly options: RuleSpecValidationOptions = {},
  ) {
    for (const spec of specs) this.register(spec);
  }

  register(spec: RuleSpec): void {
    validateRuleSpec(spec, this.options);
    this.insert(freezeTree(structuredClone(spec)));
  }

  registerLegacy(rule: Rule): void {
    // Adaptation already validates selectors and returns an immutable snapshot.
    this.insert(adaptLegacyRule(rule, this.options));
  }

  private insert(snapshot: RuleSpec): void {
    if (this.byId.has(snapshot.id)) throw new Error(`Duplicate RuleSpec id: ${snapshot.id}`);
    this.byId.set(snapshot.id, snapshot);
  }

  get(id: string): RuleSpec | undefined {
    return this.byId.get(id);
  }

  /** Highest priority first. Ties retain registration order, like the legacy engine. */
  list(filter: RuleSpecFilter = {}): readonly RuleSpec[] {
    return [...this.byId.values()]
      .filter(
        (spec) =>
          (filter.siteId === undefined || spec.siteId === filter.siteId) &&
          (filter.featureId === undefined || spec.featureId === filter.featureId) &&
          (filter.pageType === undefined || spec.pageTypes.includes(filter.pageType)),
      )
      .sort((a, b) => b.priority - a.priority);
  }
}
